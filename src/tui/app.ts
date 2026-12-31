import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { SbbbsClient, generateIdempotencyKey } from '../core/client';
import { saveSharedConfig } from '../core/config';
import { SbbbsApiError, formatUserError } from '../core/errors';
import {
  FloorAnchor,
  LoadedTopicState,
  buildTopicDocument,
  formatAuthorName,
  formatFloorReplyPrefix,
  formatRelativeTime,
  formatTopicBadges,
} from '../core/format';
import { htmlToPlainText } from '../core/htmlToMarkdown';
import { openSystemBrowser } from '../core/oidc';
import { NotificationReadTracker } from '../core/readTracker';
import {
  ForumInfo,
  NotificationItem,
  PostingNoticeContent,
  TopicKindFilter,
  TopicSort,
  TopicSummary,
} from '../core/types';
import { KeyEvent, parseInputChunk } from './input';
import { ANSI, TerminalScreen, style } from './screen';
import { padEndWidth, stringWidth, truncateWidth, wrapText } from './width';

type ViewName = 'topics' | 'detail' | 'notifications' | 'boards';

interface BoardOption {
  slug: string;
  name: string;
  kind: TopicKindFilter;
  description: string;
  canPost?: boolean;
  marketKind?: string;
}

interface RenderedDetailLine {
  text: string;
  floorNo?: number;
  isHeader?: boolean;
  isQuote?: boolean;
  isRule?: boolean;
}

type ModalState =
  | null
  | { kind: 'help' }
  | { kind: 'notice'; title: string; message: string }
  | {
      kind: 'input';
      title: string;
      hint: string;
      value: string;
      multiline?: boolean;
      allowEditor?: boolean;
      editorHeader?: string;
      onSubmit: (value: string) => Promise<void>;
    }
  | {
      kind: 'newTopicBoard';
      boards: ForumInfo[];
      selectedIndex: number;
    }
  | {
      kind: 'postingNotice';
      notice: PostingNoticeContent;
      remaining: number;
      resolve: (ok: boolean) => void;
    };

export class SbbbsTuiApp {
  private readonly screen = new TerminalScreen();
  private running = false;
  private exitResolve?: () => void;

  // View navigation
  private view: ViewName = 'topics';
  private returnViewFromDetail: 'topics' | 'notifications' = 'topics';
  private modal: ModalState = null;

  // Session & notifications metadata
  private signedIn = false;
  private username = '';
  private unreadNotifications = 0;

  // Status bar message
  private statusMessage = '';
  private statusIsError = false;
  private busy = false;
  private pendingG = false;

  // Topic list state
  private boards: BoardOption[] = [
    { slug: '', name: '全部版块', kind: '', description: '首页全站主题' },
    {
      slug: '',
      name: '今日热议',
      kind: 'hot',
      description: '当天回复最多的 30 个主题',
    },
  ];
  private rawForums: ForumInfo[] = [];
  private currentBoard: BoardOption = this.boards[0];
  private currentSort: TopicSort = 'comment';
  private topics: TopicSummary[] = [];
  private topicsNext = '';
  private topicIndex = 0;
  private topicScroll = 0;

  // Board picker state
  private boardIndex = 0;

  // Detail state
  private topicState: LoadedTopicState | null = null;
  private detailLines: RenderedDetailLine[] = [];
  private detailAnchors: FloorAnchor[] = [];
  private detailFloorRowMap = new Map<number, number>();
  private detailScroll = 0;
  private activeFloorIdx = -1; // -1 means main topic target

  // Notifications state
  private readonly readTracker = new NotificationReadTracker();
  private notifications: NotificationItem[] = [];
  private serverUnreadNotifications = 0;
  private notificationsNext = '';
  private notifIndex = 0;
  private notifScroll = 0;

  private postingNoticeTimer?: NodeJS.Timeout;
  private readonly initialTopicId?: number;

  constructor(
    private readonly client: SbbbsClient,
    options?: { initialTopicId?: number }
  ) {
    this.initialTopicId = options?.initialTopicId;
  }

  public async start(): Promise<void> {
    this.running = true;
    const onData = (buf: Buffer): void => {
      void this.handleInput(buf);
    };
    const onSigInt = (): void => {
      this.stop();
    };

    this.screen.enter(() => {
      this.rebuildDetailLines();
      this.render();
    });
    process.stdin.on('data', onData);
    process.on('SIGINT', onSigInt);

    const exitPromise = new Promise<void>((resolve) => {
      this.exitResolve = resolve;
    });

    this.render();
    void this.bootstrap();

    await exitPromise;

    process.stdin.off('data', onData);
    process.off('SIGINT', onSigInt);
    if (this.postingNoticeTimer) {
      clearInterval(this.postingNoticeTimer);
    }
    this.screen.leave();
  }

  public stop(): void {
    if (!this.running) {
      return;
    }
    this.running = false;
    this.exitResolve?.();
  }

  private setStatus(msg: string, isError = false): void {
    this.statusMessage = msg;
    this.statusIsError = isError;
    this.render();
  }

  private async bootstrap(): Promise<void> {
    await this.refreshAuthSummary();
    await this.loadSiteBoards();
    if (this.initialTopicId) {
      await this.openTopic(this.initialTopicId);
    } else {
      await this.loadTopics(false);
    }
  }

  private async refreshAuthSummary(): Promise<void> {
    const session = await this.client.getSession();
    this.signedIn = Boolean(session);
    this.username = session?.user?.username || '';
    if (this.signedIn) {
      try {
        const me = await this.client.getMe();
        this.username = me.username;
        this.readTracker.setAccount(`${this.client.getBaseUrl()}|${me.uid}`);
        this.serverUnreadNotifications = me.unread_notifications ?? 0;
        this.unreadNotifications = this.readTracker.computeEffectiveUnread(
          this.serverUnreadNotifications,
          this.notifications
        );
      } catch {
        // Might have expired/revoked; next check reflects current store.
        this.signedIn = await this.client.isSignedIn();
        if (!this.signedIn) {
          this.username = '';
          this.serverUnreadNotifications = 0;
          this.unreadNotifications = 0;
        }
      }
    } else {
      this.serverUnreadNotifications = 0;
      this.unreadNotifications = 0;
    }
    this.render();
  }

  private async loadSiteBoards(): Promise<void> {
    try {
      const site = await this.client.getSite();
      this.rawForums = site.forums || [];
      this.boards = [
        { slug: '', name: '全部版块', kind: '', description: '首页全站主题' },
        {
          slug: '',
          name: '今日热议',
          kind: 'hot',
          description: '当天回复最多的 30 个主题',
        },
        ...this.rawForums.map((f) => ({
          slug: f.slug,
          name: f.name,
          kind: '' as TopicKindFilter,
          description: f.description || '',
          canPost: f.can_post,
          marketKind: f.market_kind,
        })),
      ];
    } catch {
      // Non-fatal
    }
  }

  private async loadTopics(append: boolean): Promise<void> {
    if (this.busy) {
      return;
    }
    if (append && !this.topicsNext) {
      this.setStatus('已经是最后一页');
      return;
    }
    this.busy = true;
    this.setStatus(append ? '正在加载更多贴子…' : '正在加载贴子列表…');
    try {
      const res = await this.client.listTopics({
        forum: this.currentBoard.slug || undefined,
        sort: this.currentBoard.kind === 'hot' ? undefined : this.currentSort,
        kind: this.currentBoard.kind || undefined,
        cursor: append ? this.topicsNext : undefined,
      });
      const incoming = res.topics || [];
      if (append) {
        const seen = new Set(this.topics.map((t) => t.id));
        for (const t of incoming) {
          if (!seen.has(t.id)) {
            this.topics.push(t);
            seen.add(t.id);
          }
        }
      } else {
        this.topics = incoming;
        this.topicIndex = 0;
        this.topicScroll = 0;
      }
      this.topicsNext = res.next || '';
      if (res.sort) {
        this.currentSort = res.sort;
      }
      this.setStatus(
        `已加载 ${this.visibleTopics().length} 个主题${this.topicsNext ? '（按 ] 加载更多）' : ''}`
      );
    } catch (err) {
      this.setStatus(`加载贴子失败：${formatUserError(err)}`, true);
    } finally {
      this.busy = false;
      this.render();
    }
  }

  private visibleTopics(): TopicSummary[] {
    if (this.client.getConfig().hidePinnedTopics) {
      return this.topics.filter((t) => !t.pinned_here);
    }
    return this.topics;
  }

  private async openTopic(
    topicId: number,
    opts?: { replyId?: number; replyNo?: number }
  ): Promise<void> {
    if (this.busy) {
      return;
    }
    this.busy = true;
    this.setStatus(`正在加载主题 #${topicId}…`);
    try {
      const detail = await this.client.getTopic(topicId, {
        layout: this.client.getConfig().topicLayout,
        replyId: opts?.replyId,
        replyNo: opts?.replyNo,
      });
      const items =
        detail.layout === 'flat'
          ? [...(detail.replies ?? [])]
          : [...(detail.floors ?? [])];
      this.topicState = {
        detail,
        items,
        nextCursor: detail.next || '',
        prevCursor: detail.prev || '',
        layout: detail.layout || 'tree',
      };
      if (this.view === 'topics' || this.view === 'notifications') {
        this.returnViewFromDetail = this.view;
      }
      this.view = 'detail';
      this.detailScroll = 0;
      this.activeFloorIdx = -1;
      this.rebuildDetailLines();

      const focusNo = detail.focus?.no ?? opts?.replyNo;
      if (focusNo !== undefined) {
        const idx = this.detailAnchors.findIndex((a) => a.floorNo === focusNo);
        if (idx >= 0) {
          this.activeFloorIdx = idx;
          const row = this.detailFloorRowMap.get(focusNo);
          if (row !== undefined) {
            this.detailScroll = Math.max(0, row - 2);
          }
        }
      }

      this.setStatus(
        `主题 #${detail.id} · ${detail.reply_count} 回复 · 按 }/{ 选楼层，r 回复，? 帮助`
      );
    } catch (err) {
      this.setStatus(`加载主题失败：${formatUserError(err)}`, true);
    } finally {
      this.busy = false;
      this.render();
    }
  }

  private async loadMoreFloors(): Promise<void> {
    if (this.busy || !this.topicState || !this.topicState.nextCursor) {
      this.setStatus('已加载全部楼层');
      return;
    }
    this.busy = true;
    this.setStatus('正在加载更多楼层…');
    try {
      const page = await this.client.getTopic(this.topicState.detail.id, {
        layout: this.topicState.layout,
        order: this.topicState.detail.reply_order_desc ? 'desc' : 'asc',
        cursor: this.topicState.nextCursor,
      });
      const incoming =
        page.layout === 'flat' ? page.replies ?? [] : page.floors ?? [];
      const seen = new Set(this.topicState.items.map((i) => i.id));
      for (const item of incoming) {
        if (!seen.has(item.id)) {
          this.topicState.items.push(item);
          seen.add(item.id);
        }
      }
      this.topicState.nextCursor = page.next || '';
      this.topicState.detail.reply_count = page.reply_count;
      this.topicState.detail.floor_count = page.floor_count;
      this.rebuildDetailLines();
      this.setStatus(
        `已加载 ${this.topicState.items.length}/${this.topicState.detail.floor_count} 层`
      );
    } catch (err) {
      this.setStatus(`加载更多楼层失败：${formatUserError(err)}`, true);
    } finally {
      this.busy = false;
      this.render();
    }
  }

  private async expandActiveFloorReplies(): Promise<void> {
    if (this.busy || !this.topicState) {
      return;
    }
    const anchor =
      this.activeFloorIdx >= 0 ? this.detailAnchors[this.activeFloorIdx] : null;
    const rootNo = anchor ? anchor.rootNo : undefined;
    const targetFloor =
      rootNo !== undefined
        ? this.topicState.items.find((f) => f.no === rootNo && f.box?.next)
        : this.topicState.items.find((f) => Boolean(f.box?.next));

    if (!targetFloor || !targetFloor.box || !targetFloor.box.next) {
      this.setStatus('当前楼层没有更多待展开的楼中楼回复');
      return;
    }

    this.busy = true;
    this.setStatus(`正在展开 #${targetFloor.no} 楼更多楼中楼…`);
    try {
      const page = await this.client.getFloorReplies(
        this.topicState.detail.id,
        targetFloor.no,
        { cursor: targetFloor.box.next }
      );
      const seen = new Set(targetFloor.box.replies.map((r) => r.id));
      for (const r of page.replies) {
        if (!seen.has(r.id)) {
          targetFloor.box.replies.push(r);
          seen.add(r.id);
        }
      }
      targetFloor.box.total = page.total;
      targetFloor.box.next = page.next || '';
      this.rebuildDetailLines();
      this.setStatus(
        `#${targetFloor.no} 楼已展开 ${targetFloor.box.replies.length}/${targetFloor.box.total} 条楼中楼`
      );
    } catch (err) {
      this.setStatus(`展开楼中楼失败：${formatUserError(err)}`, true);
    } finally {
      this.busy = false;
      this.render();
    }
  }

  private rebuildDetailLines(): void {
    if (!this.topicState) {
      this.detailLines = [];
      this.detailAnchors = [];
      this.detailFloorRowMap.clear();
      return;
    }
    const model = buildTopicDocument(this.topicState, this.client.getBaseUrl());
    const maxCols = Math.max(30, this.screen.cols - 2);
    const rawLines = model.markdown.split('\n');

    const headerLineToFloor = new Map<number, number>();
    for (const a of model.anchors) {
      if (!a.isDeleted) {
        headerLineToFloor.set(a.headerLine, a.floorNo);
      }
    }

    this.detailAnchors = model.anchors.filter((a) => !a.isDeleted);
    this.detailFloorRowMap.clear();
    this.detailLines = [];

    for (let i = 0; i < rawLines.length; i++) {
      const line = rawLines[i];
      if (this.detailLines.length === 0 && line.trim() === '') {
        continue;
      }
      const floorNo = headerLineToFloor.get(i);
      const isRule = line.trim() === '---';
      const isHeader = line.startsWith('#');
      const isQuote = line.startsWith('>');

      if (floorNo !== undefined && !this.detailFloorRowMap.has(floorNo)) {
        this.detailFloorRowMap.set(floorNo, this.detailLines.length);
      }

      if (isRule) {
        this.detailLines.push({
          text: '─'.repeat(Math.min(maxCols, 72)),
          isRule: true,
        });
        continue;
      }

      const wrapped = wrapText(line, maxCols);
      for (let w = 0; w < wrapped.length; w++) {
        this.detailLines.push({
          text: wrapped[w],
          floorNo: w === 0 ? floorNo : undefined,
          isHeader,
          isQuote,
        });
      }
    }

    // Trim trailing empty lines added for VS Code bottom CodeLens spacing
    while (
      this.detailLines.length > 0 &&
      this.detailLines[this.detailLines.length - 1].text.trim() === ''
    ) {
      this.detailLines.pop();
    }
  }

  private async loadNotifications(append: boolean): Promise<void> {
    if (!this.signedIn) {
      this.setStatus('请先按 L 执行 OIDC 登录再查看通知', true);
      return;
    }
    if (this.busy) {
      return;
    }
    if (append && !this.notificationsNext) {
      this.setStatus('没有更多通知');
      return;
    }
    this.busy = true;
    this.setStatus('正在加载通知列表…');
    try {
      const res = await this.client.listNotifications({
        cursor: append ? this.notificationsNext : undefined,
        limit: 30,
      });
      if (append) {
        const seen = new Set(this.notifications.map((n) => n.id));
        for (const n of res.notifications || []) {
          if (!seen.has(n.id)) {
            this.notifications.push(n);
            seen.add(n.id);
          }
        }
      } else {
        this.notifications = res.notifications || [];
        this.notifIndex = 0;
        this.notifScroll = 0;
      }
      this.serverUnreadNotifications = res.unread ?? 0;
      this.readTracker.pruneFromServer(
        this.notifications,
        this.serverUnreadNotifications
      );
      this.unreadNotifications = this.readTracker.computeEffectiveUnread(
        this.serverUnreadNotifications,
        this.notifications
      );
      this.notificationsNext = res.next || '';
      this.view = 'notifications';
      this.setStatus(
        `通知共 ${this.notifications.length} 条（未读 ${this.unreadNotifications}）· 按 m 全部标为已读`
      );
    } catch (err) {
      this.setStatus(`加载通知失败：${formatUserError(err)}`, true);
    } finally {
      this.busy = false;
      this.render();
    }
  }

  private async markAllNotificationsRead(): Promise<void> {
    if (!this.signedIn || this.busy) {
      return;
    }
    this.busy = true;
    this.setStatus('正在将全部通知标为已读…');
    try {
      await this.client.markAllNotificationsRead();
      this.serverUnreadNotifications = 0;
      this.unreadNotifications = 0;
      this.notifications = this.notifications.map((n) => ({ ...n, read: true }));
      this.readTracker.clear();
      this.setStatus('已将全部通知标为已读');
    } catch (err) {
      this.setStatus(`标记已读失败：${formatUserError(err)}`, true);
    } finally {
      this.busy = false;
      this.render();
    }
  }

  private async handleLoginOrLogout(): Promise<void> {
    if (this.signedIn) {
      this.busy = true;
      this.setStatus('正在退出 OIDC 登录…');
      try {
        await this.client.logout();
        this.signedIn = false;
        this.username = '';
        this.unreadNotifications = 0;
        await this.loadSiteBoards();
        this.setStatus('已退出登录，当前为访客模式');
      } catch (err) {
        this.setStatus(`退出失败：${formatUserError(err)}`, true);
      } finally {
        this.busy = false;
        this.render();
      }
      return;
    }

    const cfg = this.client.getConfig();
    if (!cfg.clientId) {
      this.modal = {
        kind: 'input',
        title: '配置 OIDC client_id',
        hint: `请在论坛「个人设置 → 开发者应用」创建公开客户端（回调 ${cfg.redirectUri}），粘贴 client_id 后按 Enter`,
        value: '',
        onSubmit: async (val) => {
          const trimmed = val.trim();
          if (!trimmed) {
            this.setStatus('client_id 不能为空', true);
            return;
          }
          const updated = saveSharedConfig({ clientId: trimmed });
          this.client.updateConfig(updated);
          this.modal = null;
          await this.runOidcLogin();
        },
      };
      this.render();
      return;
    }

    await this.runOidcLogin();
  }

  private async runOidcLogin(): Promise<void> {
    if (this.busy) {
      return;
    }
    this.busy = true;
    this.setStatus('已打开系统浏览器，请在浏览器中完成烧饼论坛 OIDC 授权…');
    try {
      const session = await this.client.login((url) => openSystemBrowser(url), {
        onProgress: (msg) => this.setStatus(msg),
      });
      this.signedIn = true;
      this.username = session.user?.username || '会员';
      await this.refreshAuthSummary();
      await this.loadSiteBoards();
      this.setStatus(`OIDC 登录成功：${this.username}`);
    } catch (err) {
      this.setStatus(`OIDC 登录失败：${formatUserError(err)}`, true);
    } finally {
      this.busy = false;
      this.render();
    }
  }

  private openExternalEditor(initialText: string, headerComment: string): string | null {
    const tmpFile = path.join(
      os.tmpdir(),
      `sbbbs-tui-${process.pid}-${Date.now()}.md`
    );
    const content = headerComment
      ? `${headerComment}\n\n${initialText}`
      : initialText;
    fs.writeFileSync(tmpFile, content, 'utf8');

    this.screen.suspend();
    try {
      const envEditor = process.env.VISUAL || process.env.EDITOR;
      if (envEditor) {
        const parts = envEditor.trim().split(/\s+/);
        spawnSync(parts[0], [...parts.slice(1), tmpFile], {
          stdio: 'inherit',
          shell: process.platform === 'win32',
        });
      } else if (process.platform === 'win32') {
        const codeRes = spawnSync('code.cmd', ['--wait', tmpFile], {
          stdio: 'inherit',
          shell: true,
        });
        if (codeRes.error || codeRes.status !== 0) {
          spawnSync('notepad.exe', [tmpFile], { stdio: 'inherit' });
        }
      } else {
        const res = spawnSync('vi', [tmpFile], { stdio: 'inherit' });
        if (res.error) {
          spawnSync('nano', [tmpFile], { stdio: 'inherit' });
        }
      }

      const edited = fs.readFileSync(tmpFile, 'utf8');
      const cleaned = edited
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .filter((l) => !/^<!--[\s\S]*-->$/.test(l.trim()))
        .join('\n')
        .trim();
      return cleaned;
    } catch {
      return null;
    } finally {
      try {
        fs.unlinkSync(tmpFile);
      } catch {
        // ignore
      }
      this.screen.resume();
      this.render();
    }
  }

  private async runPostingNoticeModal(): Promise<boolean> {
    const res = await this.client.getPostingNotice();
    if (!res.required || !res.notice) {
      return true;
    }
    const startRes = await this.client.startPostingNotice();
    if (!startRes.required) {
      return true;
    }

    const notice = res.notice;
    const initialRemaining = Math.max(0, startRes.remaining ?? notice.seconds);

    return new Promise<boolean>((resolve) => {
      this.modal = {
        kind: 'postingNotice',
        notice,
        remaining: initialRemaining,
        resolve,
      };
      this.render();

      if (this.postingNoticeTimer) {
        clearInterval(this.postingNoticeTimer);
      }
      this.postingNoticeTimer = setInterval(() => {
        if (this.modal?.kind !== 'postingNotice') {
          if (this.postingNoticeTimer) {
            clearInterval(this.postingNoticeTimer);
            this.postingNoticeTimer = undefined;
          }
          return;
        }
        if (this.modal.remaining > 0) {
          this.modal.remaining -= 1;
          this.render();
        } else if (this.postingNoticeTimer) {
          clearInterval(this.postingNoticeTimer);
          this.postingNoticeTimer = undefined;
        }
      }, 1000);
    });
  }

  private async executeWriteWithNotice<T>(
    action: (key: string) => Promise<T>
  ): Promise<T | null> {
    const key = generateIdempotencyKey();
    try {
      return await action(key);
    } catch (err) {
      if (err instanceof SbbbsApiError && err.isPostingNoticeRequired()) {
        const ok = await this.runPostingNoticeModal();
        if (!ok) {
          this.setStatus('已取消首次发贴提示确认');
          return null;
        }
        return await action(key);
      }
      throw err;
    }
  }

  private showFullResultMessage(title: string, message: string): void {
    const clean = message.trim() || title;
    this.setStatus(clean);
    if (clean.includes('\n') || stringWidth(clean) > Math.max(36, this.screen.cols - 24)) {
      this.modal = { kind: 'notice', title, message: clean };
      this.render();
    }
  }

  private openReplyModal(): void {
    if (!this.topicState) {
      return;
    }
    if (!this.signedIn) {
      this.setStatus('回复贴子请先按 L 执行 OIDC 登录', true);
      return;
    }
    if (!this.topicState.detail.can_reply) {
      this.setStatus('当前主题不可回复（可能已关闭或受限）', true);
      return;
    }

    const activeFloor =
      this.activeFloorIdx >= 0 ? this.detailAnchors[this.activeFloorIdx] : null;
    const prefix = activeFloor
      ? formatFloorReplyPrefix(
          { uid: 0, username: activeFloor.authorName },
          activeFloor.floorNo
        )
      : '';
    const topicId = this.topicState.detail.id;
    const title = activeFloor
      ? `回复 #${activeFloor.floorNo} ${activeFloor.authorName}`
      : `回复主题 #${topicId}`;

    this.modal = {
      kind: 'input',
      title,
      hint: 'Enter 换行 · Ctrl+Enter (或 Ctrl+S) 发布回复 · Ctrl+E 外部编辑器 · Esc 取消',
      value: prefix,
      multiline: true,
      allowEditor: true,
      editorHeader: `<!-- ${title}（保存并关闭编辑器即可返回提交） -->`,
      onSubmit: async (text) => {
        const body = text.trim();
        if (!body) {
          this.setStatus('回复内容不能为空', true);
          return;
        }
        this.modal = null;
        this.busy = true;
        this.setStatus('正在发送回复…');
        try {
          const res = await this.executeWriteWithNotice((k) =>
            this.client.createReply(topicId, body, k)
          );
          if (!res) {
            return;
          }
          if (!res.held && res.reply && this.topicState) {
            this.topicState.detail.reply_count += 1;
            if (this.topicState.layout === 'tree' && res.root_no > 0) {
              const root = this.topicState.items.find(
                (f) => f.no === res.root_no
              );
              if (root) {
                root.box = root.box ?? {
                  replies: [],
                  total: 0,
                  next: '',
                  prev: '',
                };
                root.box.replies.push(res.reply);
                root.box.total += 1;
              }
            } else if (!this.topicState.nextCursor) {
              this.topicState.items.push(res.reply);
              this.topicState.detail.floor_count += 1;
            }
            this.rebuildDetailLines();
          }
          this.showFullResultMessage(
            `回复成功（#${res.no}）`,
            res.message || `回复成功（#${res.no}）`
          );
        } catch (err) {
          this.setStatus(`回复失败：${formatUserError(err)}`, true);
        } finally {
          this.busy = false;
          this.render();
        }
      },
    };
    this.render();
  }

  private openNewTopicFlow(): void {
    if (!this.signedIn) {
      this.setStatus('发布新贴请先按 L 执行 OIDC 登录', true);
      return;
    }
    const postable = this.rawForums.filter((f) => f.can_post && !f.market_kind);
    if (postable.length === 0) {
      this.setStatus('暂无可发贴的普通版块（交易/拼车区请到网页端发布）', true);
      return;
    }
    this.modal = {
      kind: 'newTopicBoard',
      boards: postable,
      selectedIndex: 0,
    };
    this.render();
  }

  private startNewTopicTitleInput(forum: ForumInfo): void {
    this.modal = {
      kind: 'input',
      title: `发布新贴到「${forum.name}」 · 第 1/2 步：标题`,
      hint: '输入标题后按 Enter 进入正文编写，Esc 取消',
      value: '',
      onSubmit: async (titleRaw) => {
        const title = titleRaw.trim();
        if (!title) {
          this.setStatus('标题不能为空', true);
          return;
        }
        this.modal = {
          kind: 'input',
          title: `发布新贴到「${forum.name}」 · 第 2/2 步：正文`,
          hint: 'Enter 换行 · Ctrl+Enter (或 Ctrl+S) 发布新贴 · Ctrl+E 外部编辑器 · Esc 取消',
          value: '',
          multiline: true,
          allowEditor: true,
          editorHeader: `<!-- 发布新贴到「${forum.name}」| 标题：${title}（保存关闭即发布） -->`,
          onSubmit: async (bodyRaw) => {
            const body = bodyRaw.trim();
            if (!body) {
              this.setStatus('正文不能为空', true);
              return;
            }
            this.modal = null;
            this.busy = true;
            this.setStatus(`正在发布新贴到「${forum.name}」…`);
            try {
              const res = await this.executeWriteWithNotice((k) =>
                this.client.createTopic({
                  forum: forum.slug,
                  title,
                  body,
                  idempotencyKey: k,
                })
              );
              if (!res) {
                return;
              }
              this.busy = false;
              if (!res.held && res.id) {
                await this.openTopic(res.id);
              } else {
                await this.loadTopics(false);
              }
              this.showFullResultMessage('发贴成功', res.message || '发贴成功');
              return;
            } catch (err) {
              this.setStatus(`发贴失败：${formatUserError(err)}`, true);
            } finally {
              this.busy = false;
              this.render();
            }
          },
        };
        this.render();
      },
    };
    this.render();
  }

  private async handleInput(buf: Buffer): Promise<void> {
    const events = parseInputChunk(buf);
    for (const ev of events) {
      if (!this.running) {
        return;
      }
      if (ev.ctrl && ev.name === 'c') {
        this.stop();
        return;
      }
      await this.dispatchKey(ev);
    }
  }

  private async dispatchKey(ev: KeyEvent): Promise<void> {
    if (this.modal) {
      await this.handleModalKey(ev);
      return;
    }

    // Handle `gg` sequence
    if (this.pendingG) {
      this.pendingG = false;
      if (!ev.ctrl && ev.name === 'g') {
        this.jumpTop();
        this.render();
        return;
      }
    }

    if (!ev.ctrl && ev.name === '?') {
      this.modal = { kind: 'help' };
      this.render();
      return;
    }

    if (!ev.ctrl && ev.name === 'Q') {
      this.stop();
      return;
    }

    if (this.view === 'topics') {
      await this.handleTopicsKey(ev);
    } else if (this.view === 'detail') {
      await this.handleDetailKey(ev);
    } else if (this.view === 'notifications') {
      await this.handleNotificationsKey(ev);
    } else if (this.view === 'boards') {
      await this.handleBoardsKey(ev);
    }
  }

  private async handleModalKey(ev: KeyEvent): Promise<void> {
    if (!this.modal) {
      return;
    }

    if (this.modal.kind === 'help' || this.modal.kind === 'notice') {
      if (
        ev.name === 'escape' ||
        ev.name === 'q' ||
        ev.name === '?' ||
        ev.name === 'enter' ||
        ev.name === ' '
      ) {
        this.modal = null;
        this.render();
      }
      return;
    }

    if (this.modal.kind === 'postingNotice') {
      if (ev.name === 'escape' || ev.name === 'q') {
        const resolve = this.modal.resolve;
        this.modal = null;
        if (this.postingNoticeTimer) {
          clearInterval(this.postingNoticeTimer);
          this.postingNoticeTimer = undefined;
        }
        resolve(false);
        this.render();
        return;
      }
      if (ev.name === 'enter' && this.modal.remaining <= 0) {
        const resolve = this.modal.resolve;
        try {
          await this.client.acknowledgePostingNotice();
          this.modal = null;
          resolve(true);
        } catch (err) {
          if (err instanceof SbbbsApiError && err.isTooSoon()) {
            const rem = err.remaining ?? err.retryAfter ?? 2;
            if (this.modal?.kind === 'postingNotice') {
              this.modal.remaining = rem;
            }
            this.setStatus(`还需等待 ${rem} 秒`, true);
          } else {
            this.modal = null;
            this.setStatus(`确认发贴提示失败：${formatUserError(err)}`, true);
            resolve(false);
          }
        }
        this.render();
      }
      return;
    }

    if (this.modal.kind === 'newTopicBoard') {
      const pageRows = Math.max(1, this.screen.rows - 6);
      const half = Math.max(1, Math.floor(pageRows / 2));
      if (
        ev.name === 'escape' ||
        ev.name === 'q' ||
        ev.name === 'h' ||
        ev.name === 'left'
      ) {
        this.modal = null;
        this.render();
        return;
      }
      if (ev.name === 'j' || ev.name === 'down') {
        this.modal.selectedIndex = Math.min(
          this.modal.boards.length - 1,
          this.modal.selectedIndex + 1
        );
        this.render();
        return;
      }
      if (ev.name === 'k' || ev.name === 'up') {
        this.modal.selectedIndex = Math.max(0, this.modal.selectedIndex - 1);
        this.render();
        return;
      }
      if (
        ev.name === 'pagedown' ||
        (ev.ctrl && ev.name === 'f') ||
        ev.name === ' '
      ) {
        this.modal.selectedIndex = Math.min(
          this.modal.boards.length - 1,
          this.modal.selectedIndex + pageRows
        );
        this.render();
        return;
      }
      if (ev.name === 'pageup' || (ev.ctrl && ev.name === 'b')) {
        this.modal.selectedIndex = Math.max(
          0,
          this.modal.selectedIndex - pageRows
        );
        this.render();
        return;
      }
      if (ev.ctrl && ev.name === 'd') {
        this.modal.selectedIndex = Math.min(
          this.modal.boards.length - 1,
          this.modal.selectedIndex + half
        );
        this.render();
        return;
      }
      if (ev.ctrl && ev.name === 'u') {
        this.modal.selectedIndex = Math.max(0, this.modal.selectedIndex - half);
        this.render();
        return;
      }
      if (ev.name === 'home') {
        this.modal.selectedIndex = 0;
        this.render();
        return;
      }
      if (ev.name === 'G' || ev.name === 'end') {
        this.modal.selectedIndex = Math.max(0, this.modal.boards.length - 1);
        this.render();
        return;
      }
      if (ev.name === 'enter' || ev.name === 'l' || ev.name === 'right') {
        const forum = this.modal.boards[this.modal.selectedIndex];
        if (forum) {
          this.startNewTopicTitleInput(forum);
        }
      }
      return;
    }

    if (this.modal.kind === 'input') {
      if (ev.name === 'escape') {
        this.modal = null;
        this.setStatus('已取消输入');
        return;
      }
      if (ev.ctrl && ev.name === 'e' && this.modal.allowEditor) {
        const edited = this.openExternalEditor(
          this.modal.value,
          this.modal.editorHeader || ''
        );
        if (edited !== null && edited.length > 0) {
          const submit = this.modal.onSubmit;
          await submit(edited);
        }
        return;
      }
      if (this.modal.multiline) {
        // Multiline reply/body composer: Ctrl+Enter (or Ctrl+S) submits; Enter inserts newline
        if ((ev.name === 'enter' && ev.ctrl) || (ev.ctrl && ev.name === 's')) {
          const val = this.modal.value;
          const submit = this.modal.onSubmit;
          await submit(val);
          return;
        }
        if (ev.name === 'enter' && !ev.ctrl) {
          this.modal.value += '\n';
          this.render();
          return;
        }
      } else {
        // Single-line input (title / client_id): Enter or Ctrl+Enter submits
        if (ev.name === 'enter' || (ev.ctrl && ev.name === 's')) {
          const val = this.modal.value;
          const submit = this.modal.onSubmit;
          await submit(val);
          return;
        }
      }
      if (ev.name === 'backspace') {
        const chars = Array.from(this.modal.value);
        chars.pop();
        this.modal.value = chars.join('');
        this.render();
        return;
      }
      if (ev.ctrl && ev.name === 'u') {
        this.modal.value = '';
        this.render();
        return;
      }
      if (!ev.ctrl && ev.char) {
        this.modal.value += ev.char;
        this.render();
      }
    }
  }

  private jumpTop(): void {
    if (this.view === 'topics') {
      this.topicIndex = 0;
      this.topicScroll = 0;
    } else if (this.view === 'detail') {
      this.detailScroll = 0;
      this.activeFloorIdx = -1;
    } else if (this.view === 'notifications') {
      this.notifIndex = 0;
      this.notifScroll = 0;
    } else if (this.view === 'boards') {
      this.boardIndex = 0;
    }
  }

  private async handleTopicsKey(ev: KeyEvent): Promise<void> {
    const list = this.visibleTopics();
    const listRows = Math.max(1, this.screen.rows - 4);
    const half = Math.max(1, Math.floor(listRows / 2));

    if (ev.name === 'q') {
      this.stop();
      return;
    }
    if (ev.name === 'j' || ev.name === 'down') {
      this.topicIndex = Math.min(Math.max(0, list.length - 1), this.topicIndex + 1);
      this.ensureTopicScroll(listRows);
      this.render();
      return;
    }
    if (ev.name === 'k' || ev.name === 'up') {
      this.topicIndex = Math.max(0, this.topicIndex - 1);
      this.ensureTopicScroll(listRows);
      this.render();
      return;
    }
    if (ev.name === 'pagedown' || (ev.ctrl && ev.name === 'f') || ev.name === ' ') {
      this.topicIndex = Math.min(
        Math.max(0, list.length - 1),
        this.topicIndex + listRows
      );
      this.ensureTopicScroll(listRows);
      this.render();
      return;
    }
    if (ev.name === 'pageup' || (ev.ctrl && ev.name === 'b')) {
      this.topicIndex = Math.max(0, this.topicIndex - listRows);
      this.ensureTopicScroll(listRows);
      this.render();
      return;
    }
    if (ev.ctrl && ev.name === 'd') {
      this.topicIndex = Math.min(Math.max(0, list.length - 1), this.topicIndex + half);
      this.ensureTopicScroll(listRows);
      this.render();
      return;
    }
    if (ev.ctrl && ev.name === 'u') {
      this.topicIndex = Math.max(0, this.topicIndex - half);
      this.ensureTopicScroll(listRows);
      this.render();
      return;
    }
    if (ev.name === 'g') {
      this.pendingG = true;
      return;
    }
    if (ev.name === 'home') {
      this.jumpTop();
      this.render();
      return;
    }
    if (ev.name === 'G' || ev.name === 'end') {
      this.topicIndex = Math.max(0, list.length - 1);
      this.ensureTopicScroll(listRows);
      this.render();
      return;
    }
    if (ev.name === 'enter' || ev.name === 'l' || ev.name === 'right') {
      const topic = list[this.topicIndex];
      if (topic) {
        await this.openTopic(topic.id);
      }
      return;
    }
    if (ev.name === ']') {
      await this.loadTopics(true);
      return;
    }
    if (ev.name === 'R') {
      await this.refreshAuthSummary();
      await this.loadTopics(false);
      return;
    }
    if (ev.name === 'b') {
      this.boardIndex = Math.max(
        0,
        this.boards.findIndex(
          (b) =>
            b.slug === this.currentBoard.slug &&
            b.kind === this.currentBoard.kind
        )
      );
      this.view = 'boards';
      this.render();
      return;
    }
    if (ev.name === 's') {
      this.currentBoard =
        this.currentBoard.kind === 'hot' ? this.boards[0] : this.currentBoard;
      this.currentSort = this.currentSort === 'comment' ? 'post' : 'comment';
      await this.loadTopics(false);
      return;
    }
    if (ev.name === 'n') {
      this.openNewTopicFlow();
      return;
    }
    if (ev.name === 'N') {
      await this.loadNotifications(false);
      return;
    }
    if (ev.name === 'L') {
      await this.handleLoginOrLogout();
      return;
    }
    if (ev.name === 'o') {
      const topic = list[this.topicIndex];
      if (topic) {
        const url = this.client.resolveWebUrl(topic.url || `/t/${topic.id}/`);
        await openSystemBrowser(url).catch((e) =>
          this.setStatus(`打开浏览器失败：${formatUserError(e)}`, true)
        );
        this.setStatus(`已在浏览器打开：${url}`);
      }
    }
  }

  private async handleBoardsKey(ev: KeyEvent): Promise<void> {
    const pageRows = Math.max(1, this.screen.rows - 4);
    const half = Math.max(1, Math.floor(pageRows / 2));

    if (ev.name === 'escape' || ev.name === 'q' || ev.name === 'h' || ev.name === 'left') {
      this.view = 'topics';
      this.render();
      return;
    }
    if (ev.name === 'j' || ev.name === 'down') {
      this.boardIndex = Math.min(this.boards.length - 1, this.boardIndex + 1);
      this.render();
      return;
    }
    if (ev.name === 'k' || ev.name === 'up') {
      this.boardIndex = Math.max(0, this.boardIndex - 1);
      this.render();
      return;
    }
    if (ev.name === 'pagedown' || (ev.ctrl && ev.name === 'f') || ev.name === ' ') {
      this.boardIndex = Math.min(this.boards.length - 1, this.boardIndex + pageRows);
      this.render();
      return;
    }
    if (ev.name === 'pageup' || (ev.ctrl && ev.name === 'b')) {
      this.boardIndex = Math.max(0, this.boardIndex - pageRows);
      this.render();
      return;
    }
    if (ev.ctrl && ev.name === 'd') {
      this.boardIndex = Math.min(this.boards.length - 1, this.boardIndex + half);
      this.render();
      return;
    }
    if (ev.ctrl && ev.name === 'u') {
      this.boardIndex = Math.max(0, this.boardIndex - half);
      this.render();
      return;
    }
    if (ev.name === 'g') {
      this.pendingG = true;
      return;
    }
    if (ev.name === 'home') {
      this.boardIndex = 0;
      this.render();
      return;
    }
    if (ev.name === 'G' || ev.name === 'end') {
      this.boardIndex = Math.max(0, this.boards.length - 1);
      this.render();
      return;
    }
    if (ev.name === 'enter' || ev.name === 'l' || ev.name === 'right') {
      const picked = this.boards[this.boardIndex];
      if (picked) {
        this.currentBoard = picked;
        this.view = 'topics';
        await this.loadTopics(false);
      }
    }
  }

  private async handleDetailKey(ev: KeyEvent): Promise<void> {
    const bodyRows = Math.max(1, this.screen.rows - 4);
    const maxScroll = Math.max(0, this.detailLines.length - bodyRows);
    const half = Math.max(1, Math.floor(bodyRows / 2));

    if (ev.name === 'q' || ev.name === 'h' || ev.name === 'left' || ev.name === 'escape') {
      this.view = this.returnViewFromDetail;
      this.render();
      return;
    }
    if (ev.name === 'j' || ev.name === 'down') {
      this.detailScroll = Math.min(maxScroll, this.detailScroll + 1);
      this.render();
      return;
    }
    if (ev.name === 'k' || ev.name === 'up') {
      this.detailScroll = Math.max(0, this.detailScroll - 1);
      this.render();
      return;
    }
    if (ev.name === 'pagedown' || (ev.ctrl && ev.name === 'f') || ev.name === ' ') {
      this.detailScroll = Math.min(maxScroll, this.detailScroll + bodyRows);
      this.render();
      return;
    }
    if (ev.name === 'pageup' || (ev.ctrl && ev.name === 'b')) {
      this.detailScroll = Math.max(0, this.detailScroll - bodyRows);
      this.render();
      return;
    }
    if (ev.ctrl && ev.name === 'd') {
      this.detailScroll = Math.min(maxScroll, this.detailScroll + half);
      this.render();
      return;
    }
    if (ev.ctrl && ev.name === 'u') {
      this.detailScroll = Math.max(0, this.detailScroll - half);
      this.render();
      return;
    }
    if (ev.name === 'g') {
      this.pendingG = true;
      return;
    }
    if (ev.name === 'home') {
      this.jumpTop();
      this.render();
      return;
    }
    if (ev.name === 'G' || ev.name === 'end') {
      this.detailScroll = maxScroll;
      this.render();
      return;
    }
    // Step floor-by-floor for targeted replies (`}` / Tab next, `{` / Shift+Tab prev, `0` reset to main topic)
    if (ev.name === '}' || (ev.name === 'tab' && !ev.shift)) {
      if (this.detailAnchors.length > 0) {
        this.activeFloorIdx = Math.min(
          this.detailAnchors.length - 1,
          this.activeFloorIdx + 1
        );
        const anchor = this.detailAnchors[this.activeFloorIdx];
        const row = this.detailFloorRowMap.get(anchor.floorNo);
        if (row !== undefined) {
          this.detailScroll = Math.min(maxScroll, Math.max(0, row - 2));
        }
        this.setStatus(
          `选中回复目标：#${anchor.floorNo} ${anchor.authorName}（按 r 回复该楼，0 恢复回复主贴）`
        );
      }
      return;
    }
    if (ev.name === '{' || (ev.name === 'tab' && ev.shift)) {
      if (this.activeFloorIdx > 0) {
        this.activeFloorIdx -= 1;
        const anchor = this.detailAnchors[this.activeFloorIdx];
        const row = this.detailFloorRowMap.get(anchor.floorNo);
        if (row !== undefined) {
          this.detailScroll = Math.min(maxScroll, Math.max(0, row - 2));
        }
        this.setStatus(
          `选中回复目标：#${anchor.floorNo} ${anchor.authorName}（按 r 回复该楼，0 恢复回复主贴）`
        );
      } else {
        this.activeFloorIdx = -1;
        this.detailScroll = 0;
        this.setStatus('回复目标：主贴');
      }
      return;
    }
    if (ev.name === '0') {
      this.activeFloorIdx = -1;
      this.setStatus('回复目标已重置为主贴');
      return;
    }
    if (ev.name === 'r') {
      this.openReplyModal();
      return;
    }
    if (ev.name === 'e') {
      await this.expandActiveFloorReplies();
      return;
    }
    if (ev.name === ']') {
      await this.loadMoreFloors();
      return;
    }
    if (ev.name === 'R' && this.topicState) {
      await this.openTopic(this.topicState.detail.id);
      return;
    }
    if (ev.name === 'b') {
      this.boardIndex = Math.max(
        0,
        this.boards.findIndex(
          (b) =>
            b.slug === this.currentBoard.slug &&
            b.kind === this.currentBoard.kind
        )
      );
      this.view = 'boards';
      this.render();
      return;
    }
    if (ev.name === 'n') {
      this.openNewTopicFlow();
      return;
    }
    if (ev.name === 'N') {
      await this.loadNotifications(false);
      return;
    }
    if (ev.name === 'L') {
      await this.handleLoginOrLogout();
      return;
    }
    if (ev.name === 'o' && this.topicState) {
      const url = this.client.resolveWebUrl(
        this.topicState.detail.url || `/t/${this.topicState.detail.id}/`
      );
      await openSystemBrowser(url).catch((e) =>
        this.setStatus(`打开浏览器失败：${formatUserError(e)}`, true)
      );
      this.setStatus(`已在浏览器打开：${url}`);
    }
  }

  private async handleNotificationsKey(ev: KeyEvent): Promise<void> {
    const listRows = Math.max(1, this.screen.rows - 4);
    const half = Math.max(1, Math.floor(listRows / 2));

    if (ev.name === 'q' || ev.name === 'h' || ev.name === 'left' || ev.name === 'escape') {
      this.view = 'topics';
      this.render();
      return;
    }
    if (ev.name === 'j' || ev.name === 'down') {
      this.notifIndex = Math.min(
        Math.max(0, this.notifications.length - 1),
        this.notifIndex + 1
      );
      this.ensureNotifScroll(listRows);
      this.render();
      return;
    }
    if (ev.name === 'k' || ev.name === 'up') {
      this.notifIndex = Math.max(0, this.notifIndex - 1);
      this.ensureNotifScroll(listRows);
      this.render();
      return;
    }
    if (ev.name === 'pagedown' || (ev.ctrl && ev.name === 'f') || ev.name === ' ') {
      this.notifIndex = Math.min(
        Math.max(0, this.notifications.length - 1),
        this.notifIndex + listRows
      );
      this.ensureNotifScroll(listRows);
      this.render();
      return;
    }
    if (ev.name === 'pageup' || (ev.ctrl && ev.name === 'b')) {
      this.notifIndex = Math.max(0, this.notifIndex - listRows);
      this.ensureNotifScroll(listRows);
      this.render();
      return;
    }
    if (ev.ctrl && ev.name === 'd') {
      this.notifIndex = Math.min(
        Math.max(0, this.notifications.length - 1),
        this.notifIndex + half
      );
      this.ensureNotifScroll(listRows);
      this.render();
      return;
    }
    if (ev.ctrl && ev.name === 'u') {
      this.notifIndex = Math.max(0, this.notifIndex - half);
      this.ensureNotifScroll(listRows);
      this.render();
      return;
    }
    if (ev.name === 'g') {
      this.pendingG = true;
      return;
    }
    if (ev.name === 'home') {
      this.jumpTop();
      this.render();
      return;
    }
    if (ev.name === 'G' || ev.name === 'end') {
      this.notifIndex = Math.max(0, this.notifications.length - 1);
      this.ensureNotifScroll(listRows);
      this.render();
      return;
    }
    if (ev.name === 'enter' || ev.name === 'l' || ev.name === 'right') {
      const n = this.notifications[this.notifIndex];
      if (!n) {
        return;
      }
      if (!this.readTracker.isRead(n)) {
        this.readTracker.markViewed(n.id);
        this.unreadNotifications = this.readTracker.computeEffectiveUnread(
          this.serverUnreadNotifications,
          this.notifications
        );
        if (this.serverUnreadNotifications > 0 && this.unreadNotifications === 0) {
          void this.client
            .markAllNotificationsRead()
            .then(() => {
              this.serverUnreadNotifications = 0;
              this.notifications = this.notifications.map((item) => ({
                ...item,
                read: true,
              }));
              this.readTracker.clear();
              this.render();
            })
            .catch(() => undefined);
        }
        this.render();
      }
      if (n.topic?.id) {
        await this.openTopic(n.topic.id, {
          replyId: n.topic.reply_id ?? undefined,
          replyNo: n.topic.reply_no ?? undefined,
        });
      } else {
        const text = htmlToPlainText(
          n.content_html || n.content,
          this.client.getBaseUrl()
        );
        this.setStatus(`[${n.kind_label || n.kind}] ${text}`);
      }
      return;
    }
    if (ev.name === 'm') {
      await this.markAllNotificationsRead();
      return;
    }
    if (ev.name === ']') {
      await this.loadNotifications(true);
      return;
    }
    if (ev.name === 'R') {
      await this.loadNotifications(false);
      return;
    }
    if (ev.name === 'b') {
      this.boardIndex = Math.max(
        0,
        this.boards.findIndex(
          (b) =>
            b.slug === this.currentBoard.slug &&
            b.kind === this.currentBoard.kind
        )
      );
      this.view = 'boards';
      this.render();
      return;
    }
    if (ev.name === 'n') {
      this.openNewTopicFlow();
      return;
    }
    if (ev.name === 'L') {
      await this.handleLoginOrLogout();
      return;
    }
    if (ev.name === 'o') {
      const n = this.notifications[this.notifIndex];
      if (n?.topic?.id) {
        const url = this.client.resolveWebUrl(
          n.topic.url || `/t/${n.topic.id}/`
        );
        await openSystemBrowser(url).catch((e) =>
          this.setStatus(`打开浏览器失败：${formatUserError(e)}`, true)
        );
        this.setStatus(`已在浏览器打开：${url}`);
      }
    }
  }

  private ensureTopicScroll(visibleRows: number): void {
    if (this.topicIndex < this.topicScroll) {
      this.topicScroll = this.topicIndex;
    } else if (this.topicIndex >= this.topicScroll + visibleRows) {
      this.topicScroll = this.topicIndex - visibleRows + 1;
    }
  }

  private ensureNotifScroll(visibleRows: number): void {
    if (this.notifIndex < this.notifScroll) {
      this.notifScroll = this.notifIndex;
    } else if (this.notifIndex >= this.notifScroll + visibleRows) {
      this.notifScroll = this.notifIndex - visibleRows + 1;
    }
  }

  private render(): void {
    if (!this.running) {
      return;
    }
    const cols = this.screen.cols;
    const rows = this.screen.rows;
    const lines: string[] = [];

    // Header bar
    const userPart = this.signedIn
      ? `@${this.username || '已登录'}${
          this.unreadNotifications > 0 ? ` [未读:${this.unreadNotifications}]` : ''
        }`
      : '访客模式 (按 L 登录)';

    let leftTitle = '烧饼论坛 TUI';
    if (this.view === 'topics') {
      const sortLabel =
        this.currentBoard.kind === 'hot'
          ? '热议'
          : this.currentSort === 'post'
          ? '最新发布'
          : '最新回复';
      leftTitle = `烧饼论坛 · ${this.currentBoard.name} (${sortLabel})`;
    } else if (this.view === 'detail' && this.topicState) {
      leftTitle = `主题 #${this.topicState.detail.id} · ${this.topicState.detail.title}`;
    } else if (this.view === 'notifications') {
      leftTitle = `烧饼论坛 · 通知提醒（未读 ${this.unreadNotifications}）`;
    } else if (this.view === 'boards') {
      leftTitle = '烧饼论坛 · 选择版块';
    }

    lines.push(this.screen.bar(leftTitle, userPart, ANSI.inverse));

    // Main content rows (rows - 3: header + status + hints)
    const bodyHeight = Math.max(1, rows - 3);

    if (this.modal) {
      const modalRender = this.renderModalLines(cols, bodyHeight);
      lines.push(...modalRender.lines);
      lines.push(this.renderStatusBar(cols));
      lines.push(this.renderHintsBar(cols));
      this.screen.render(lines, modalRender.cursor);
      return;
    }

    if (this.view === 'topics') {
      lines.push(...this.renderTopicsBody(cols, bodyHeight));
    } else if (this.view === 'boards') {
      lines.push(...this.renderBoardsBody(cols, bodyHeight));
    } else if (this.view === 'detail') {
      lines.push(...this.renderDetailBody(cols, bodyHeight));
    } else if (this.view === 'notifications') {
      lines.push(...this.renderNotificationsBody(cols, bodyHeight));
    }

    lines.push(this.renderStatusBar(cols));
    lines.push(this.renderHintsBar(cols));
    this.screen.render(lines);
  }

  private renderTopicsBody(cols: number, height: number): string[] {
    const out: string[] = [];
    const list = this.visibleTopics();

    if (list.length === 0) {
      out.push(
        style(
          ` ${this.busy ? '正在加载贴子列表…' : '暂无贴子，按 R 刷新或按 b 切换版块'}`,
          ANSI.fgGray
        )
      );
      while (out.length < height) out.push('');
      return out;
    }

    this.ensureTopicScroll(height);
    for (let r = 0; r < height; r++) {
      const idx = this.topicScroll + r;
      const t = list[idx];
      if (!t) {
        out.push('');
        continue;
      }
      const selected = idx === this.topicIndex;
      const badges = formatTopicBadges(t);
      const badgeStr = badges.length > 0 ? `[${badges.join('][')}] ` : '';
      const meta = `${!this.currentBoard.slug ? `${t.forum.name} · ` : ''}${formatAuthorName(
        t.author
      )} · ${t.reply_count}回 · ${formatRelativeTime(
        t.last_reply_at || t.created_at
      )}`;
      const metaTrunc = truncateWidth(meta, Math.min(36, Math.floor(cols * 0.4)));
      const metaW = stringWidth(metaTrunc);
      const titleBudget = Math.max(10, cols - metaW - 4);
      const titleStr = truncateWidth(`${badgeStr}${t.title}`, titleBudget);
      const prefix = selected ? '▸ ' : '  ';
      const rowText = `${prefix}${padEndWidth(titleStr, titleBudget)}  ${metaTrunc}`;

      if (selected) {
        out.push(style(padEndWidth(rowText, cols), ANSI.inverse));
      } else {
        const styledMeta = style(metaTrunc, ANSI.fgGray);
        out.push(`${prefix}${padEndWidth(titleStr, titleBudget)}  ${styledMeta}`);
      }
    }
    return out;
  }

  private renderBoardsBody(cols: number, height: number): string[] {
    const out: string[] = [];
    const scroll = Math.max(0, this.boardIndex - Math.floor(height / 2));

    for (let r = 0; r < height; r++) {
      const idx = scroll + r;
      const b = this.boards[idx];
      if (!b) {
        out.push('');
        continue;
      }
      const selected = idx === this.boardIndex;
      const marker =
        b.slug === this.currentBoard.slug && b.kind === this.currentBoard.kind
          ? '● '
          : '  ';
      const slugPart = b.slug ? `/${b.slug}` : b.kind || 'all';
      const desc = b.description ? ` — ${b.description}` : '';
      const text = truncateWidth(
        `${selected ? '▸ ' : '  '}${marker}${b.name} (${slugPart})${desc}`,
        cols
      );
      out.push(
        selected ? style(padEndWidth(text, cols), ANSI.inverse) : text
      );
    }
    return out;
  }

  private renderDetailBody(cols: number, height: number): string[] {
    const out: string[] = [];
    if (!this.topicState) {
      out.push(style(' 尚未加载主题', ANSI.fgGray));
      while (out.length < height) out.push('');
      return out;
    }

    const activeFloorNo =
      this.activeFloorIdx >= 0
        ? this.detailAnchors[this.activeFloorIdx]?.floorNo
        : undefined;

    for (let r = 0; r < height; r++) {
      const lineIdx = this.detailScroll + r;
      const item = this.detailLines[lineIdx];
      if (!item) {
        out.push('');
        continue;
      }

      const isActiveFloor =
        activeFloorNo !== undefined && item.floorNo === activeFloorNo;
      const prefix = isActiveFloor ? '▸ ' : '  ';
      const content = truncateWidth(`${prefix}${item.text}`, cols);

      if (isActiveFloor) {
        out.push(style(padEndWidth(content, cols), ANSI.inverse));
      } else if (item.isHeader) {
        out.push(style(content, ANSI.bold, ANSI.fgCyan));
      } else if (item.isRule) {
        out.push(style(content, ANSI.fgGray));
      } else if (item.isQuote) {
        out.push(style(content, ANSI.fgGray));
      } else {
        out.push(content);
      }
    }
    return out;
  }

  private renderNotificationsBody(cols: number, height: number): string[] {
    const out: string[] = [];
    if (this.notifications.length === 0) {
      out.push(style(' 暂无通知', ANSI.fgGray));
      while (out.length < height) out.push('');
      return out;
    }

    this.ensureNotifScroll(height);
    for (let r = 0; r < height; r++) {
      const idx = this.notifScroll + r;
      const n = this.notifications[idx];
      if (!n) {
        out.push('');
        continue;
      }
      const selected = idx === this.notifIndex;
      const isRead = this.readTracker.isRead(n);
      const dot = isRead ? '  ' : '● ';
      const sender = n.sender ? `${formatAuthorName(n.sender)} ` : '';
      const floor = n.topic?.reply_no ? `#${n.topic.reply_no} ` : '';
      const title =
        n.topic?.title ||
        htmlToPlainText(n.content_html || n.content, this.client.getBaseUrl());
      const when = formatRelativeTime(n.created_at);
      const line = truncateWidth(
        `${selected ? '▸' : ' '} ${dot}[${n.kind_label || n.kind}] ${sender}${floor}${title} · ${when}`,
        cols
      );

      if (selected) {
        out.push(style(padEndWidth(line, cols), ANSI.inverse));
      } else if (!isRead) {
        out.push(style(line, ANSI.bold, ANSI.fgYellow));
      } else {
        out.push(line);
      }
    }
    return out;
  }

  private renderModalLines(
    cols: number,
    height: number
  ): { lines: string[]; cursor?: { row: number; col: number } } {
    const out: string[] = [];
    let cursor: { row: number; col: number } | undefined;

    if (this.modal?.kind === 'notice') {
      out.push(style(` ${this.modal.title}`, ANSI.bold, ANSI.fgGreen));
      out.push('');
      const wrapped = wrapText(this.modal.message, Math.max(20, cols - 4));
      for (const l of wrapped) {
        if (out.length < height - 2) {
          out.push(`  ${l}`);
        }
      }
      out.push('');
      out.push(style(' 按 Enter / Esc / 空格关闭提示', ANSI.fgGray));
      while (out.length < height) out.push('');
      return { lines: out };
    }

    if (this.modal?.kind === 'help') {
      const helpLines = [
        style(' 烧饼论坛 TUI · 统一快捷键指南', ANSI.bold, ANSI.fgCyan),
        '',
        ' 【全局导航（各视图统一）】',
        '   j / ↓ , k / ↑            向下 / 向上移动',
        '   PgDn / Ctrl+f / Space    向下翻整页',
        '   PgUp / Ctrl+b            向上翻整页',
        '   Ctrl+d / Ctrl+u          向下 / 向上翻半页',
        '   gg / Home , G / End      跳到顶部 / 底部',
        '   Enter / l / →            打开 / 确认',
        '   h / ← / Esc / q          返回上一页（列表页按 q 退出）',
        '   Q / Ctrl+c               直接退出 TUI',
        '   ]                        加载下一页（贴子 / 楼层 / 通知统一）',
        '   R                        刷新当前视图',
        '   o                        在浏览器打开当前贴子',
        '   b / n / N / L            切版块 / 发新贴 / 通知 / 登录或退出',
        '',
        ' 【贴子列表】  s: 切换排序（最新回复 / 最新发布）',
        ' 【通知列表】  m: 全部通知标为已读',
        ' 【贴子详情】  }/Tab、{/Shift+Tab: 选回复目标楼层  0: 重置为主贴',
        '               r: 回复主贴或选中楼层  e: 展开更多楼中楼',
        ' 【回复/正文输入框】',
        '   Enter                    换行',
        '   Ctrl+Enter / Ctrl+S      发布 / 发送',
        '   Ctrl+E / Ctrl+U / Esc    外部编辑器 / 清空 / 取消',
        '',
        style(' 按 Esc / q / Enter / 空格关闭帮助', ANSI.fgGray),
      ];
      for (let i = 0; i < height; i++) {
        out.push(truncateWidth(helpLines[i] ?? '', cols));
      }
      return { lines: out };
    }

    if (this.modal?.kind === 'newTopicBoard') {
      out.push(
        style(
          ' 发布新贴 · 请选择版块（j/k 选择，Enter 确认，Esc 取消）',
          ANSI.bold,
          ANSI.fgCyan
        )
      );
      out.push('');
      for (let i = 0; i < this.modal.boards.length && out.length < height; i++) {
        const f = this.modal.boards[i];
        const sel = i === this.modal.selectedIndex;
        const text = truncateWidth(
          `${sel ? '▸ ' : '  '}${f.name} (/${f.slug})${
            f.description ? ` — ${f.description}` : ''
          }`,
          cols
        );
        out.push(sel ? style(padEndWidth(text, cols), ANSI.inverse) : text);
      }
      while (out.length < height) out.push('');
      return { lines: out };
    }

    if (this.modal?.kind === 'postingNotice') {
      const { notice, remaining } = this.modal;
      out.push(style(` ${notice.title}`, ANSI.bold, ANSI.fgYellow));
      out.push('');
      for (let i = 0; i < notice.items.length; i++) {
        const item = notice.items[i];
        const wrapped = wrapText(
          `${i + 1}. 【${item.heading}】${item.text}`,
          Math.max(20, cols - 4)
        );
        for (const l of wrapped) {
          if (out.length < height - 3) {
            out.push(`  ${l}`);
          }
        }
        if (out.length < height - 3) out.push('');
      }
      out.push(
        remaining > 0
          ? style(
              ` 请先阅读以上发贴提示，剩余 ${remaining} 秒…（按 Esc 取消）`,
              ANSI.bold,
              ANSI.fgYellow
            )
          : style(
              ` 倒计时结束！按 Enter 确认「${notice.button || '我已阅读，开始发贴'}」，或 Esc 取消`,
              ANSI.bold,
              ANSI.fgGreen
            )
      );
      while (out.length < height) out.push('');
      return { lines: out };
    }

    if (this.modal?.kind === 'input') {
      out.push(style(` ${this.modal.title}`, ANSI.bold, ANSI.fgCyan));
      out.push(style(` ${truncateWidth(this.modal.hint, cols - 2)}`, ANSI.fgGray));
      out.push('');

      const startRow = out.length;
      const availableRows = Math.max(1, height - startRow);
      const wrapWidth = Math.max(20, cols - 6);

      const logicalLines = this.modal.value.split('\n');
      const displayRows: string[] = [];
      for (let li = 0; li < logicalLines.length; li++) {
        const prefix = this.modal.multiline ? `${String(li + 1).padStart(2, ' ')} │ ` : '> ';
        const contPrefix = this.modal.multiline ? '   │ ' : '  ';
        const wrapped = wrapText(logicalLines[li], wrapWidth);
        for (let wi = 0; wi < wrapped.length; wi++) {
          displayRows.push(`${wi === 0 ? prefix : contPrefix}${wrapped[wi]}`);
        }
      }

      const visibleSlice =
        displayRows.length > availableRows
          ? displayRows.slice(displayRows.length - availableRows)
          : displayRows;

      for (const rowText of visibleSlice) {
        out.push(`  ${rowText}`);
      }

      const lastRow = visibleSlice[visibleSlice.length - 1] ?? '> ';
      cursor = {
        row: 1 + startRow + Math.max(0, visibleSlice.length - 1),
        col: Math.min(cols - 1, 2 + stringWidth(lastRow)),
      };
      while (out.length < height) out.push('');
      return { lines: out, cursor };
    }

    while (out.length < height) out.push('');
    return { lines: out };
  }

  private renderStatusBar(cols: number): string {
    const msg = this.statusMessage || '就绪';
    const color = this.statusIsError ? ANSI.fgRed : ANSI.fgGreen;
    let right = '';
    if (this.view === 'detail' && this.topicState) {
      const target =
        this.activeFloorIdx >= 0
          ? `目标: #${this.detailAnchors[this.activeFloorIdx]?.floorNo} @${this.detailAnchors[this.activeFloorIdx]?.authorName}`
          : '目标: 主贴';
      const pct =
        this.detailLines.length <= 1
          ? 100
          : Math.min(
              100,
              Math.round(
                ((this.detailScroll + Math.max(1, this.screen.rows - 3)) /
                  this.detailLines.length) *
                  100
              )
            );
      right = `${target} | ${pct}%`;
    }
    const rightW = stringWidth(right);
    const leftBudget = Math.max(10, cols - rightW - 2);
    const leftText = truncateWidth(` ${msg}`, leftBudget);
    return `${style(padEndWidth(leftText, Math.max(0, cols - rightW - 1)), color)} ${style(
      right,
      ANSI.fgGray
    )}`;
  }

  private renderHintsBar(cols: number): string {
    let hints = '';
    if (this.modal?.kind === 'input') {
      hints = this.modal.multiline
        ? 'Ctrl+Enter/Ctrl+S:发布 | Enter:换行 | Ctrl+E:外部编辑器 | Ctrl+U:清空 | Esc:取消'
        : 'Enter:确认 | Ctrl+U:清空 | Esc:取消';
    } else if (this.modal?.kind === 'postingNotice') {
      hints = 'Enter:确认已阅读(倒计时结束后) | Esc:取消';
    } else if (this.modal?.kind === 'notice') {
      hints = 'Enter/Esc/空格:关闭提示';
    } else if (this.view === 'topics') {
      hints =
        'j/k/↑/↓:移动 PgUp/PgDn/Space:翻页 Enter:看贴 ]:下一页 b:版块 s:排序 n:发贴 N:通知 R:刷新 o:浏览器 L:登录 ?:帮助 q:退出';
    } else if (this.view === 'detail') {
      hints =
        'j/k/↑/↓:滚动 PgUp/PgDn/Space:翻页 }/{:选楼层 0:主贴 r:回复 e:楼中楼 ]:下一页 R:刷新 o:浏览器 h/Esc:返回 ?:帮助';
    } else if (this.view === 'notifications') {
      hints =
        'j/k/↑/↓:移动 PgUp/PgDn/Space:翻页 Enter:直达贴子 m:全部已读 ]:下一页 R:刷新 o:浏览器 h/Esc:返回';
    } else if (this.view === 'boards') {
      hints = 'j/k/↑/↓:选择版块 PgUp/PgDn:翻页 Enter:确认 h/Esc:返回';
    }
    return style(truncateWidth(` ${hints}`, cols), ANSI.fgGray);
  }
}
