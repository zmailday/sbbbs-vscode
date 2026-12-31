import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { SbbbsClient } from '../core/client';
import { formatUserError } from '../core/errors';
import { openUrlInBrowser } from './browserFallback';
import { showFullNotice } from './noticeHelper';
import { executeWriteWithGuidance } from './postingNotice';
import { TopicDocumentProvider } from './topicDocumentProvider';

export interface NewTopicDraftMeta {
  kind: 'new-topic';
  forumSlug: string;
  forumName: string;
}

export interface ReplyDraftMeta {
  kind: 'reply';
  topicId: number;
  topicTitle: string;
  floorNo?: number;
  authorName?: string;
}

export type DraftMeta = NewTopicDraftMeta | ReplyDraftMeta;

const DRAFT_DIR = path.join(os.tmpdir(), 'sbbbs-vscode-drafts');

function encodeDraftHeader(meta: DraftMeta): string {
  return `<!-- sbbbs-draft ${JSON.stringify(meta)} -->`;
}

export function parseDraftDocument(
  text: string
): { meta: DraftMeta; body: string } | null {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const first = lines[0]?.trim() ?? '';
  const match = first.match(/^<!--\s*sbbbs-draft\s+(\{[\s\S]*\})\s*-->$/);
  if (!match) {
    return null;
  }
  try {
    const meta = JSON.parse(match[1]) as DraftMeta;
    if (meta.kind !== 'new-topic' && meta.kind !== 'reply') {
      return null;
    }
    const rest = lines.slice(1).join('\n');
    return { meta, body: rest };
  } catch {
    return null;
  }
}

export function extractTitleAndBody(raw: string): {
  title: string;
  body: string;
} {
  const lines = raw.replace(/\r\n?/g, '\n').split('\n');
  let titleIndex = -1;
  let title = '';

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      continue;
    }
    if (trimmed.startsWith('<!--') && trimmed.endsWith('-->')) {
      continue;
    }
    const headingMatch = trimmed.match(/^#\s+(.+)$/);
    title = headingMatch ? headingMatch[1].trim() : trimmed;
    titleIndex = i;
    break;
  }

  if (titleIndex < 0) {
    return { title: '', body: '' };
  }

  const bodyLines = lines
    .slice(titleIndex + 1)
    .filter((l) => !/^<!--[\s\S]*-->$/.test(l.trim()));

  return {
    title,
    body: bodyLines.join('\n').trim(),
  };
}

export class DraftComposer implements vscode.CodeLensProvider, vscode.Disposable {
  private readonly _onDidChangeCodeLenses = new vscode.EventEmitter<void>();
  public readonly onDidChangeCodeLenses = this._onDidChangeCodeLenses.event;
  private readonly disposables: vscode.Disposable[] = [];

  constructor(
    private readonly client: SbbbsClient,
    private readonly topicDocs: TopicDocumentProvider,
    private readonly onTopicCreated: () => void,
    private readonly onReplyCreated: () => void
  ) {
    this.disposables.push(
      vscode.window.onDidChangeActiveTextEditor((editor) => {
        void this.updateDraftContext(editor);
      })
    );
    void this.updateDraftContext(vscode.window.activeTextEditor);
  }

  public isDraftDocument(doc: vscode.TextDocument | undefined): boolean {
    if (!doc || doc.uri.scheme !== 'file') {
      return false;
    }
    const firstLine = doc.lineCount > 0 ? doc.lineAt(0).text : '';
    return /^<!--\s*sbbbs-draft\s+\{/.test(firstLine.trim());
  }

  private async updateDraftContext(
    editor: vscode.TextEditor | undefined
  ): Promise<void> {
    const isDraft = this.isDraftDocument(editor?.document);
    await vscode.commands.executeCommand(
      'setContext',
      'sbbbs.isDraftEditor',
      isDraft
    );
  }

  public provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
    if (!this.isDraftDocument(document)) {
      return [];
    }
    const parsed = parseDraftDocument(document.getText());
    if (!parsed) {
      return [];
    }
    const range = new vscode.Range(0, 0, 0, 0);
    const label =
      parsed.meta.kind === 'new-topic'
        ? `$(send) 发布新贴到「${parsed.meta.forumName}」`
        : parsed.meta.floorNo
        ? `$(send) 发送回复到 #${parsed.meta.floorNo}`
        : `$(send) 发送回复到主题 #${parsed.meta.topicId}`;

    return [
      new vscode.CodeLens(range, {
        title: label,
        command: 'sbbbs.publishDraft',
        arguments: [document.uri],
      }),
    ];
  }

  public async openNewTopicDraft(): Promise<void> {
    if (!(await this.client.isSignedIn())) {
      const pick = await vscode.window.showWarningMessage(
        '发布新贴需要先执行 OIDC 登录。',
        '立即登录'
      );
      if (pick === '立即登录') {
        await vscode.commands.executeCommand('sbbbs.login');
      }
      return;
    }

    const site = await this.client.getSite();
    const postable = site.forums.filter((f) => f.can_post && !f.market_kind);
    const marketForums = site.forums.filter((f) => Boolean(f.market_kind));

    interface BoardPickItem extends vscode.QuickPickItem {
      slug?: string;
      name?: string;
      openMarketWeb?: boolean;
    }

    const items: BoardPickItem[] = postable.map((f) => ({
      label: f.name,
      description: `/${f.slug}`,
      detail: f.description || undefined,
      slug: f.slug,
      name: f.name,
    }));

    if (marketForums.length > 0) {
      items.push({
        label: '$(globe) 交易 / 拼车区（在网页集市表单发布）',
        description: marketForums.map((f) => f.name).join(' / '),
        detail: '交易与拼车版块需填写专用信息卡，将为您在浏览器中打开网页发贴页',
        openMarketWeb: true,
      });
    }

    const selected = await vscode.window.showQuickPick(items, {
      title: '发布新贴 · 选择版块',
      placeHolder: '请选择要发布到的版块',
    });

    if (!selected) {
      return;
    }

    if (selected.openMarketWeb) {
      const pagePath = site.pages?.topic_new || '/new/';
      await openUrlInBrowser(
        this.client.resolveWebUrl(pagePath),
        this.client.getConfig()
      );
      return;
    }

    const title = await vscode.window.showInputBox({
      title: `发布新贴到「${selected.name}」`,
      prompt: '请输入贴子标题（留空可在草稿第一行 `# 标题` 中填写）',
      placeHolder: '例如：分享一个实用小工具',
      ignoreFocusOut: true,
    });

    if (title === undefined) {
      return;
    }

    const meta: NewTopicDraftMeta = {
      kind: 'new-topic',
      forumSlug: selected.slug!,
      forumName: selected.name!,
    };

    const content = [
      encodeDraftHeader(meta),
      `# ${title.trim() || '在此填写贴子标题'}`,
      '',
      '<!-- 请在下方编写 Markdown 正文，完成后点击顶部的「发布新贴」CodeLens 或编辑器右上角发送图标 -->',
      '',
    ].join('\n');

    await this.openDraftFile(`new-topic-${selected.slug}-${Date.now()}.md`, content, 4);
  }

  public async openReplyDraft(args?: {
    topicId?: number;
    floorNo?: number;
    authorName?: string;
  }): Promise<void> {
    if (!(await this.client.isSignedIn())) {
      const pick = await vscode.window.showWarningMessage(
        '回复贴子需要先执行 OIDC 登录。',
        '立即登录'
      );
      if (pick === '立即登录') {
        await vscode.commands.executeCommand('sbbbs.login');
      }
      return;
    }

    const topicId = args?.topicId ?? this.topicDocs.getActiveTopicId();
    if (topicId === null) {
      vscode.window.showInformationMessage('请先打开一个烧饼论坛贴子。');
      return;
    }

    const entry = this.topicDocs.getEntry(topicId);
    if (entry && !entry.state.detail.can_reply) {
      vscode.window.showWarningMessage('当前贴子不可回复（可能已关闭或受限）。');
      return;
    }

    const meta: ReplyDraftMeta = {
      kind: 'reply',
      topicId,
      topicTitle: entry?.state.detail.title || `主题 #${topicId}`,
      floorNo: args?.floorNo,
      authorName: args?.authorName,
    };

    const prefix =
      args?.floorNo && args?.authorName
        ? `@${args.authorName} #${args.floorNo} `
        : '';

    const content = [
      encodeDraftHeader(meta),
      `<!-- 回复：${meta.topicTitle}（写完后点击顶部「发送回复」CodeLens 或右上角发送图标） -->`,
      '',
      prefix,
    ].join('\n');

    await this.openDraftFile(`reply-${topicId}-${Date.now()}.md`, content, 3);
  }

  private async openDraftFile(
    filename: string,
    content: string,
    cursorLine: number
  ): Promise<void> {
    fs.mkdirSync(DRAFT_DIR, { recursive: true });
    const filePath = path.join(DRAFT_DIR, filename);
    fs.writeFileSync(filePath, content, 'utf8');

    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(filePath));
    const editor = await vscode.window.showTextDocument(doc, {
      viewColumn: vscode.ViewColumn.Beside,
      preview: false,
    });

    const line = Math.min(cursorLine, Math.max(0, doc.lineCount - 1));
    const col = doc.lineAt(line).text.length;
    const pos = new vscode.Position(line, col);
    editor.selection = new vscode.Selection(pos, pos);
    await this.updateDraftContext(editor);
  }

  public async publishDraft(uri?: vscode.Uri): Promise<void> {
    const doc = uri
      ? await vscode.workspace.openTextDocument(uri)
      : vscode.window.activeTextEditor?.document;

    if (!doc || !this.isDraftDocument(doc)) {
      vscode.window.showInformationMessage('当前编辑器不是烧饼论坛草稿文档。');
      return;
    }

    const parsed = parseDraftDocument(doc.getText());
    if (!parsed) {
      vscode.window.showErrorMessage('草稿头部元数据损坏，请重新创建草稿。');
      return;
    }

    if (doc.isDirty) {
      await doc.save();
    }

    if (parsed.meta.kind === 'new-topic') {
      await this.submitNewTopic(doc, parsed.meta, parsed.body);
    } else {
      await this.submitReply(doc, parsed.meta, parsed.body);
    }
  }

  private async submitNewTopic(
    doc: vscode.TextDocument,
    meta: NewTopicDraftMeta,
    rawBody: string
  ): Promise<void> {
    const { title, body } = extractTitleAndBody(rawBody);
    if (!title || title === '在此填写贴子标题') {
      vscode.window.showWarningMessage('请先填写有效的贴子标题（第一行 `# 标题`）。');
      return;
    }
    if (!body) {
      vscode.window.showWarningMessage('贴子正文不能为空。');
      return;
    }

    const site = await this.client.getSite();
    const fallbackUrl = this.client.resolveWebUrl(
      site.pages?.topic_new || '/new/'
    );

    try {
      const res = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: `正在发布新贴到「${meta.forumName}」…`,
        },
        () =>
          executeWriteWithGuidance(this.client, fallbackUrl, (key) =>
            this.client.createTopic({
              forum: meta.forumSlug,
              title,
              body,
              idempotencyKey: key,
            })
          )
      );

      if (!res) {
        return;
      }

      await this.closeAndCleanupDraft(doc);

      if (res.held && res.review && res.review_url) {
        const pick = await showFullNotice(
          '主题已提交（等待首贴审核）',
          res.message || '主题已提交，等待首贴审核',
          ['查看审核进度']
        );
        if (pick === '查看审核进度') {
          await openUrlInBrowser(
            this.client.resolveWebUrl(res.review_url),
            this.client.getConfig()
          );
        }
      } else {
        await showFullNotice('发贴成功', res.message || '发贴成功！');
      }

      this.onTopicCreated();
      if (!res.held && res.id) {
        await this.topicDocs.openTopic(res.id, { forceRefresh: true });
      }
    } catch (err) {
      vscode.window.showErrorMessage(`发贴失败：${formatUserError(err)}`);
    }
  }

  private async submitReply(
    doc: vscode.TextDocument,
    meta: ReplyDraftMeta,
    rawBody: string
  ): Promise<void> {
    const cleaned = rawBody
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .filter((l) => !/^<!--[\s\S]*-->$/.test(l.trim()))
      .join('\n')
      .trim();

    if (!cleaned) {
      vscode.window.showWarningMessage('回复内容不能为空。');
      return;
    }

    const entry = this.topicDocs.getEntry(meta.topicId);
    const fallbackUrl = this.client.resolveWebUrl(
      entry?.state.detail.url || `/t/${meta.topicId}/`
    );

    try {
      const res = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: `正在发送回复到主题 #${meta.topicId}…`,
        },
        () =>
          executeWriteWithGuidance(this.client, fallbackUrl, (key) =>
            this.client.createReply(meta.topicId, cleaned, key)
          )
      );

      if (!res) {
        return;
      }

      await this.closeAndCleanupDraft(doc);
      this.topicDocs.applyCreatedReply(meta.topicId, res);

      if (res.held && res.review && res.review_url) {
        const pick = await showFullNotice(
          '回复已提交（等待首贴审核）',
          res.message || '回复已提交，等待首贴审核',
          ['查看审核进度']
        );
        if (pick === '查看审核进度') {
          await openUrlInBrowser(
            this.client.resolveWebUrl(res.review_url),
            this.client.getConfig()
          );
        }
      } else {
        await showFullNotice(
          `回复成功（#${res.no}）`,
          res.message || `回复成功（#${res.no}）`
        );
      }

      if (!res.held && entry && entry.state.nextCursor && res.root_no === 0) {
        await this.topicDocs.loadTopic(meta.topicId, { replyNo: res.no });
      }
      this.onReplyCreated();
    } catch (err) {
      vscode.window.showErrorMessage(`回复失败：${formatUserError(err)}`);
    }
  }

  private async closeAndCleanupDraft(doc: vscode.TextDocument): Promise<void> {
    const filePath = doc.uri.fsPath;
    for (const group of vscode.window.tabGroups.all) {
      for (const tab of group.tabs) {
        if (
          tab.input instanceof vscode.TabInputText &&
          tab.input.uri.toString() === doc.uri.toString()
        ) {
          try {
            await vscode.window.tabGroups.close(tab);
          } catch {
            // ignore
          }
        }
      }
    }
    try {
      if (filePath.startsWith(DRAFT_DIR) && fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    } catch {
      // ignore
    }
  }

  public dispose(): void {
    this._onDidChangeCodeLenses.dispose();
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
