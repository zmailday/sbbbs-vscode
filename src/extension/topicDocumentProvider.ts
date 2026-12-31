import * as vscode from 'vscode';
import { SbbbsClient } from '../core/client';
import {
  LoadedTopicState,
  TopicDocumentModel,
  buildTopicDocument,
} from '../core/format';
import { CreateReplyResponse, ReplyItem } from '../core/types';

export const SBBBS_SCHEME = 'sbbbs';

export function buildTopicUri(topicId: number): vscode.Uri {
  return vscode.Uri.parse(`${SBBBS_SCHEME}:/topic/${topicId}.md`);
}

export function parseTopicIdFromUri(uri: vscode.Uri): number | null {
  if (uri.scheme !== SBBBS_SCHEME) {
    return null;
  }
  const m = uri.path.match(/^\/topic\/(\d+)\.md$/);
  if (!m) {
    return null;
  }
  return Number(m[1]);
}

interface CachedTopicEntry {
  state: LoadedTopicState;
  model: TopicDocumentModel;
}

export class TopicDocumentProvider
  implements
    vscode.TextDocumentContentProvider,
    vscode.CodeLensProvider,
    vscode.DocumentLinkProvider
{
  private readonly _onDidChange = new vscode.EventEmitter<vscode.Uri>();
  public readonly onDidChange = this._onDidChange.event;

  private readonly _onDidChangeCodeLenses = new vscode.EventEmitter<void>();
  public readonly onDidChangeCodeLenses = this._onDidChangeCodeLenses.event;

  private readonly cache = new Map<number, CachedTopicEntry>();

  constructor(private readonly client: SbbbsClient) {}

  public getEntry(topicId: number): CachedTopicEntry | undefined {
    return this.cache.get(topicId);
  }

  public getEntryByUri(uri: vscode.Uri): CachedTopicEntry | undefined {
    const id = parseTopicIdFromUri(uri);
    return id !== null ? this.cache.get(id) : undefined;
  }

  public getActiveTopicId(): number | null {
    const activeUri = vscode.window.activeTextEditor?.document.uri;
    if (!activeUri) {
      return null;
    }
    return parseTopicIdFromUri(activeUri);
  }

  public async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
    const topicId = parseTopicIdFromUri(uri);
    if (topicId === null) {
      return '# 无效的烧饼论坛文档路径';
    }
    const cached = this.cache.get(topicId);
    if (cached) {
      return cached.model.markdown;
    }
    await this.loadTopic(topicId);
    return this.cache.get(topicId)?.model.markdown ?? '# 加载失败';
  }

  public provideCodeLenses(
    document: vscode.TextDocument
  ): vscode.CodeLens[] {
    const topicId = parseTopicIdFromUri(document.uri);
    if (topicId === null) {
      return [];
    }
    const entry = this.cache.get(topicId);
    if (!entry) {
      return [];
    }

    const { model, state } = entry;
    const lenses: vscode.CodeLens[] = [];
    const headerRange = new vscode.Range(
      model.topicHeaderLine,
      0,
      model.topicHeaderLine,
      0
    );

    if (state.detail.can_reply) {
      lenses.push(
        new vscode.CodeLens(headerRange, {
          title: '$(comment) 回复主贴',
          command: 'sbbbs.replyTopic',
          arguments: [{ topicId }],
        })
      );
    }

    lenses.push(
      new vscode.CodeLens(headerRange, {
        title: '$(refresh) 刷新贴子',
        command: 'sbbbs.refreshActiveTopic',
        arguments: [topicId],
      })
    );

    lenses.push(
      new vscode.CodeLens(headerRange, {
        title: '$(globe) 浏览器打开',
        command: 'sbbbs.openInBrowser',
        arguments: [
          {
            url: state.detail.url || `/t/${topicId}/`,
            topicId,
          },
        ],
      })
    );

    if (state.nextCursor) {
      lenses.push(
        new vscode.CodeLens(headerRange, {
          title: `$(chevron-down) 加载更多楼层 (${state.items.length}/${state.detail.floor_count})`,
          command: 'sbbbs.loadMoreReplies',
          arguments: [topicId],
        })
      );
    }

    // Add 1-click in-VS Code image preview CodeLenses on lines containing images
    const imagesByLine = new Map<number, typeof model.images>();
    for (const img of model.images) {
      const list = imagesByLine.get(img.line) ?? [];
      list.push(img);
      imagesByLine.set(img.line, list);
    }
    for (const [line, imgs] of imagesByLine.entries()) {
      const range = new vscode.Range(line, 0, line, 0);
      imgs.forEach((img, idx) => {
        const suffix = imgs.length > 1 ? ` #${idx + 1}` : '';
        lenses.push(
          new vscode.CodeLens(range, {
            title: `$(file-media) 在 VS Code 中查看图片${suffix}`,
            command: 'sbbbs.viewImage',
            arguments: [img.url],
          })
        );
      });
    }

    for (const anchor of model.anchors) {
      if (anchor.hasMoreBox && anchor.boxExpandLine !== undefined) {
        const range = new vscode.Range(
          anchor.boxExpandLine,
          0,
          anchor.boxExpandLine,
          0
        );
        lenses.push(
          new vscode.CodeLens(range, {
            title: `$(unfold) 展开 #${anchor.floorNo} 楼更多楼中楼 (${anchor.boxLoadedCount ?? 0}/${anchor.boxTotalCount ?? '?'})`,
            command: 'sbbbs.expandFloorReplies',
            arguments: [topicId, anchor.floorNo],
          })
        );
      }
    }

    if (model.loadMoreFloorsLine !== null && state.nextCursor) {
      const moreRange = new vscode.Range(
        model.loadMoreFloorsLine,
        0,
        model.loadMoreFloorsLine,
        0
      );
      lenses.push(
        new vscode.CodeLens(moreRange, {
          title: `$(chevron-down) 加载更多楼层（已加载 ${state.items.length}/${state.detail.floor_count}）`,
          command: 'sbbbs.loadMoreReplies',
          arguments: [topicId],
        })
      );
    }

    return lenses;
  }

  public provideDocumentLinks(
    document: vscode.TextDocument
  ): vscode.DocumentLink[] {
    const entry = this.getEntryByUri(document.uri);
    if (!entry) {
      return [];
    }
    return entry.model.images.map((img) => {
      const range = new vscode.Range(
        img.line,
        img.labelStart,
        img.line,
        img.labelEnd
      );
      const target = vscode.Uri.parse(
        `command:sbbbs.viewImage?${encodeURIComponent(JSON.stringify([img.url]))}`
      );
      const link = new vscode.DocumentLink(range, target);
      link.tooltip = '在 VS Code 中查看图片（Ctrl+点击）';
      return link;
    });
  }

  public async refreshOpenTopics(): Promise<void> {
    const openIds = new Set<number>();
    for (const doc of vscode.workspace.textDocuments) {
      const id = parseTopicIdFromUri(doc.uri);
      if (id !== null) {
        openIds.add(id);
      }
    }
    this.cache.clear();
    for (const id of openIds) {
      try {
        await this.loadTopic(id);
      } catch {
        // ignore individual reload failure
      }
    }
  }

  public async loadTopic(
    topicId: number,
    opts?: { replyId?: number; replyNo?: number }
  ): Promise<CachedTopicEntry> {
    const detail = await this.client.getTopic(topicId, {
      layout: this.client.getConfig().topicLayout,
      replyId: opts?.replyId,
      replyNo: opts?.replyNo,
    });

    const items =
      detail.layout === 'flat'
        ? [...(detail.replies ?? [])]
        : [...(detail.floors ?? [])];

    const state: LoadedTopicState = {
      detail,
      items,
      nextCursor: detail.next || '',
      prevCursor: detail.prev || '',
      layout: detail.layout || 'tree',
    };

    const model = buildTopicDocument(state, this.client.getBaseUrl());
    const entry: CachedTopicEntry = { state, model };
    this.cache.set(topicId, entry);

    const uri = buildTopicUri(topicId);
    this._onDidChange.fire(uri);
    this._onDidChangeCodeLenses.fire();
    return entry;
  }

  public async openTopic(
    topicId: number,
    opts?: { replyId?: number; replyNo?: number; forceRefresh?: boolean }
  ): Promise<vscode.TextEditor> {
    const needsLoad =
      opts?.forceRefresh ||
      opts?.replyId !== undefined ||
      opts?.replyNo !== undefined ||
      !this.cache.has(topicId);

    const entry = needsLoad
      ? await this.loadTopic(topicId, {
          replyId: opts?.replyId,
          replyNo: opts?.replyNo,
        })
      : this.cache.get(topicId)!;

    const uri = buildTopicUri(topicId);
    const doc = await vscode.workspace.openTextDocument(uri);
    if (doc.languageId !== 'markdown') {
      await vscode.languages.setTextDocumentLanguage(doc, 'markdown');
    }
    const editor = await vscode.window.showTextDocument(doc, {
      preview: true,
      preserveFocus: false,
    });

    // Focus requested floor if navigating from a notification
    const focusNo =
      entry.state.detail.focus?.no ?? opts?.replyNo ?? undefined;
    if (focusNo !== undefined) {
      const targetAnchor = entry.model.anchors.find(
        (a) => a.floorNo === focusNo
      );
      if (targetAnchor) {
        const pos = new vscode.Position(targetAnchor.headerLine, 0);
        editor.selection = new vscode.Selection(pos, pos);
        editor.revealRange(
          new vscode.Range(pos, pos),
          vscode.TextEditorRevealType.InCenter
        );
      }
    }

    return editor;
  }

  public async loadMoreReplies(topicId: number): Promise<boolean> {
    const entry = this.cache.get(topicId);
    if (!entry || !entry.state.nextCursor) {
      return false;
    }

    const page = await this.client.getTopic(topicId, {
      layout: entry.state.layout,
      order: entry.state.detail.reply_order_desc ? 'desc' : 'asc',
      cursor: entry.state.nextCursor,
    });

    const incoming =
      page.layout === 'flat' ? page.replies ?? [] : page.floors ?? [];
    const seen = new Set(entry.state.items.map((item) => item.id));
    for (const item of incoming) {
      if (!seen.has(item.id)) {
        entry.state.items.push(item);
        seen.add(item.id);
      }
    }
    entry.state.nextCursor = page.next || '';
    entry.state.detail.reply_count = page.reply_count;
    entry.state.detail.floor_count = page.floor_count;

    entry.model = buildTopicDocument(entry.state, this.client.getBaseUrl());
    this._onDidChange.fire(buildTopicUri(topicId));
    this._onDidChangeCodeLenses.fire();
    return true;
  }

  public async expandFloorReplies(
    topicId: number,
    floorNo: number
  ): Promise<boolean> {
    const entry = this.cache.get(topicId);
    if (!entry) {
      return false;
    }
    const floor = entry.state.items.find((f) => f.no === floorNo);
    if (!floor || !floor.box || !floor.box.next) {
      return false;
    }

    const page = await this.client.getFloorReplies(topicId, floorNo, {
      cursor: floor.box.next,
    });

    const seen = new Set(floor.box.replies.map((r) => r.id));
    for (const r of page.replies) {
      if (!seen.has(r.id)) {
        floor.box.replies.push(r);
        seen.add(r.id);
      }
    }
    floor.box.total = page.total;
    floor.box.next = page.next || '';
    floor.box.prev = page.prev || '';

    entry.model = buildTopicDocument(entry.state, this.client.getBaseUrl());
    this._onDidChange.fire(buildTopicUri(topicId));
    this._onDidChangeCodeLenses.fire();
    return true;
  }

  /**
   * Optimistically merges a newly posted reply returned by POST /replies/
   * directly into the cached virtual document (per sb.sb API spec §四).
   */
  public applyCreatedReply(
    topicId: number,
    res: CreateReplyResponse
  ): void {
    const entry = this.cache.get(topicId);
    if (!entry || res.held || !res.reply) {
      return;
    }

    const reply: ReplyItem = res.reply;
    entry.state.detail.reply_count += 1;

    if (entry.state.layout === 'tree' && res.root_no > 0) {
      const rootFloor = entry.state.items.find((f) => f.no === res.root_no);
      if (rootFloor) {
        if (!rootFloor.box) {
          rootFloor.box = {
            replies: [],
            total: 0,
            next: '',
            prev: '',
          };
        }
        if (!rootFloor.box.replies.some((r) => r.id === reply.id)) {
          rootFloor.box.replies.push(reply);
          rootFloor.box.total += 1;
        }
      }
    } else if (!entry.state.nextCursor) {
      // Only append directly if we are already at the end of loaded floors.
      if (!entry.state.items.some((f) => f.id === reply.id)) {
        entry.state.items.push(reply);
        entry.state.detail.floor_count += 1;
      }
    }

    entry.model = buildTopicDocument(entry.state, this.client.getBaseUrl());
    this._onDidChange.fire(buildTopicUri(topicId));
    this._onDidChangeCodeLenses.fire();
  }

  public dispose(): void {
    this._onDidChange.dispose();
    this._onDidChangeCodeLenses.dispose();
  }
}
