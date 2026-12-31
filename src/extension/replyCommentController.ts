import * as vscode from 'vscode';
import { SbbbsClient } from '../core/client';
import { formatUserError } from '../core/errors';
import { showFullNotice } from './noticeHelper';
import { executeWriteWithGuidance } from './postingNotice';
import {
  SBBBS_SCHEME,
  TopicDocumentProvider,
  buildTopicUri,
  parseTopicIdFromUri,
} from './topicDocumentProvider';

export class ReplyCommentController implements vscode.Disposable {
  private readonly controller: vscode.CommentController;
  private readonly openThreads = new Map<string, vscode.CommentThread>();

  constructor(
    private readonly client: SbbbsClient,
    private readonly topicDocs: TopicDocumentProvider,
    private readonly onAfterReply: () => void
  ) {
    this.controller = vscode.comments.createCommentController(
      'sbbbs-reply',
      '烧饼论坛回复'
    );

    this.controller.options = {
      prompt: '输入 Markdown 回复（回复特定楼层会自动附加 @用户名 #楼层 前缀）',
      placeHolder: '支持 Markdown，点击「发送回复」提交',
    };

    this.controller.commentingRangeProvider = {
      provideCommentingRanges: (document: vscode.TextDocument) => {
        if (document.uri.scheme !== SBBBS_SCHEME) {
          return [];
        }
        const entry = this.topicDocs.getEntryByUri(document.uri);
        if (!entry || !entry.state.detail.can_reply) {
          return [];
        }
        return entry.model.commentableLines.map(
          (line) => new vscode.Range(line, 0, line, 0)
        );
      },
    };
  }

  /**
   * Programmatically opens VS Code's native inline Comment API reply box
   * on the main topic divider (or a specific floor line) so replying to the
   * main topic uses the exact same inline UI as replying to a floor.
   */
  public async openReplyBox(
    topicIdArg?: number,
    target?: { floorNo: number; authorName: string }
  ): Promise<void> {
    if (!(await this.client.isSignedIn())) {
      const pick = await vscode.window.showWarningMessage(
        '回复贴子需要先通过 OIDC 登录烧饼论坛。',
        '立即登录'
      );
      if (pick === '立即登录') {
        await vscode.commands.executeCommand('sbbbs.login');
      }
      return;
    }

    const topicId = topicIdArg ?? this.topicDocs.getActiveTopicId();
    if (topicId === null) {
      vscode.window.showInformationMessage('请先打开一个烧饼论坛贴子。');
      return;
    }

    let entry = this.topicDocs.getEntry(topicId);
    if (!entry) {
      entry = await this.topicDocs.loadTopic(topicId);
    }
    if (!entry.state.detail.can_reply) {
      vscode.window.showWarningMessage('当前贴子不可回复（可能已关闭或受限）。');
      return;
    }

    const uri = buildTopicUri(topicId);
    let anchorLine = entry.model.topicReplyAnchorLine;
    let label = '回复主贴';

    if (target) {
      const anchor = entry.model.anchors.find(
        (a) => a.floorNo === target.floorNo
      );
      if (anchor) {
        anchorLine = anchor.headerLine;
        label = `回复 #${target.floorNo} ${target.authorName}`;
      }
    }

    // Ensure the topic virtual document is open & scroll to the reply box position
    const doc = await vscode.workspace.openTextDocument(uri);
    const editor = await vscode.window.showTextDocument(doc, {
      preview: true,
      preserveFocus: false,
    });
    const range = new vscode.Range(anchorLine, 0, anchorLine, 0);
    editor.revealRange(range, vscode.TextEditorRevealType.InCenter);

    const threadKey = `${topicId}:${anchorLine}`;
    const existing = this.openThreads.get(threadKey);
    if (existing) {
      existing.collapsibleState =
        vscode.CommentThreadCollapsibleState.Expanded;
      return;
    }

    const thread = this.controller.createCommentThread(uri, range, []);
    thread.canReply = true;
    thread.label = label;
    thread.collapsibleState = vscode.CommentThreadCollapsibleState.Expanded;
    this.openThreads.set(threadKey, thread);
  }

  private removeTrackedThread(thread: vscode.CommentThread): void {
    for (const [key, value] of this.openThreads.entries()) {
      if (value === thread) {
        this.openThreads.delete(key);
        break;
      }
    }
  }

  public async submitReply(commentReply: vscode.CommentReply): Promise<void> {
    const thread = commentReply.thread;
    const rawBody = commentReply.text.trim();
    if (!rawBody) {
      vscode.window.showWarningMessage('回复内容不能为空。');
      return;
    }

    const topicId = parseTopicIdFromUri(thread.uri);
    if (topicId === null) {
      return;
    }

    if (!(await this.client.isSignedIn())) {
      const pick = await vscode.window.showWarningMessage(
        '回复贴子需要先通过 OIDC 登录烧饼论坛。',
        '立即登录'
      );
      if (pick === '立即登录') {
        await vscode.commands.executeCommand('sbbbs.login');
      }
      return;
    }

    const entry = this.topicDocs.getEntry(topicId);
    const line = thread.range?.start.line ?? 0;
    const target = entry?.model.lineToTarget.get(line);

    let finalBody = rawBody;
    if (target && target.kind === 'reply') {
      const expectedPrefix = `@${target.authorName} #${target.floorNo} `;
      // Avoid double-prefixing if user already wrote `@name #N` manually.
      const alreadyHasFloorRef = /^@\S+[ \t]+#\d+\b/.test(rawBody);
      if (!alreadyHasFloorRef) {
        finalBody = `${expectedPrefix}${rawBody}`;
      }
    }

    const webUrl = this.client.resolveWebUrl(
      entry?.state.detail.url || `/t/${topicId}/`
    );

    try {
      const res = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title:
            target && target.kind === 'reply'
              ? `正在回复 #${target.floorNo} ${target.authorName}…`
              : '正在发送回复…',
        },
        () =>
          executeWriteWithGuidance(this.client, webUrl, (key) =>
            this.client.createReply(topicId, finalBody, key)
          )
      );

      if (!res) {
        return;
      }

      // Keep virtual doc clean: dispose temporary thread and render the new reply directly in document!
      this.removeTrackedThread(thread);
      thread.dispose();
      this.topicDocs.applyCreatedReply(topicId, res);

      if (res.held && res.review && res.review_url) {
        const pick = await showFullNotice(
          '回复已提交（等待首贴审核）',
          res.message || '回复已提交，等待首贴审核',
          ['查看审核进度']
        );
        if (pick === '查看审核进度') {
          await vscode.env.openExternal(
            vscode.Uri.parse(this.client.resolveWebUrl(res.review_url))
          );
        }
      } else {
        await showFullNotice(
          `回复成功（#${res.no}）`,
          res.message || `回复成功（#${res.no}）`
        );
      }

      // If we were not at the last page of floors, refresh so user can see context cleanly.
      if (!res.held && entry && entry.state.nextCursor && res.root_no === 0) {
        await this.topicDocs.loadTopic(topicId, { replyNo: res.no });
      }

      this.onAfterReply();
    } catch (err) {
      vscode.window.showErrorMessage(`回复失败：${formatUserError(err)}`);
    }
  }

  public cancelReply(commentReply: vscode.CommentReply): void {
    this.removeTrackedThread(commentReply.thread);
    commentReply.thread.dispose();
  }

  public dispose(): void {
    for (const thread of this.openThreads.values()) {
      thread.dispose();
    }
    this.openThreads.clear();
    this.controller.dispose();
  }
}
