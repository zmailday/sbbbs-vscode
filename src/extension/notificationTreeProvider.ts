import * as vscode from 'vscode';
import { SbbbsClient } from '../core/client';
import { formatUserError } from '../core/errors';
import { formatAuthorName, formatRelativeTime } from '../core/format';
import { htmlToPlainText } from '../core/htmlToMarkdown';
import { NotificationReadTracker } from '../core/readTracker';
import { NotificationItem } from '../core/types';

export type NotificationTreeNode =
  | { kind: 'notification'; item: NotificationItem }
  | { kind: 'loadMore' }
  | { kind: 'loginPrompt' }
  | { kind: 'empty'; label: string };

export class NotificationTreeProvider
  implements vscode.TreeDataProvider<NotificationTreeNode>
{
  private readonly _onDidChangeTreeData =
    new vscode.EventEmitter<NotificationTreeNode | undefined | void>();
  public readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  private readonly readTracker = new NotificationReadTracker();
  private items: NotificationItem[] = [];
  private serverUnreadCount = 0;
  private nextCursor = '';
  private signedIn = false;
  private loading = false;
  private treeView?: vscode.TreeView<NotificationTreeNode>;

  constructor(
    private readonly client: SbbbsClient,
    private readonly onUnreadChanged: (unread: number, signedIn: boolean) => void
  ) {}

  public attachView(view: vscode.TreeView<NotificationTreeNode>): void {
    this.treeView = view;
    this.updateBadge();
  }

  private getEffectiveUnread(): number {
    return this.readTracker.computeEffectiveUnread(
      this.serverUnreadCount,
      this.items
    );
  }

  private updateBadge(): void {
    const unread = this.getEffectiveUnread();
    if (this.treeView) {
      this.treeView.badge =
        this.signedIn && unread > 0
          ? {
              value: unread,
              tooltip: `${unread} 条未读通知`,
            }
          : undefined;
      this.treeView.description = this.signedIn
        ? unread > 0
          ? `${unread} 条未读`
          : '全部已读'
        : '未登录';
    }
    this.onUnreadChanged(unread, this.signedIn);
  }

  public getTreeItem(element: NotificationTreeNode): vscode.TreeItem {
    if (element.kind === 'loginPrompt') {
      const item = new vscode.TreeItem(
        '点击执行 OIDC 登录以查看通知',
        vscode.TreeItemCollapsibleState.None
      );
      item.iconPath = new vscode.ThemeIcon('sign-in');
      item.command = { command: 'sbbbs.login', title: 'OIDC 登录' };
      return item;
    }

    if (element.kind === 'empty') {
      const item = new vscode.TreeItem(
        element.label,
        vscode.TreeItemCollapsibleState.None
      );
      item.iconPath = new vscode.ThemeIcon('bell');
      return item;
    }

    if (element.kind === 'loadMore') {
      const item = new vscode.TreeItem(
        '加载更多通知…',
        vscode.TreeItemCollapsibleState.None
      );
      item.iconPath = new vscode.ThemeIcon('chevron-down');
      item.command = {
        command: 'sbbbs.refreshNotifications',
        title: '加载更多通知',
        arguments: [true],
      };
      return item;
    }

    const n = element.item;
    const isRead = this.readTracker.isRead(n);
    const dot = isRead ? '' : '● ';
    const sender = n.sender ? `${formatAuthorName(n.sender)} · ` : '';
    const titleText =
      n.topic?.title ||
      htmlToPlainText(n.content_html || n.content, this.client.getBaseUrl()) ||
      n.kind_label;

    const item = new vscode.TreeItem(
      `${dot}[${n.kind_label || n.kind}] ${titleText}`,
      vscode.TreeItemCollapsibleState.None
    );

    const floorHint = n.topic?.reply_no ? `#${n.topic.reply_no} · ` : '';
    item.description = `${sender}${floorHint}${formatRelativeTime(n.created_at)}`;
    item.iconPath = new vscode.ThemeIcon(isRead ? 'bell' : 'bell-dot');

    const tip = new vscode.MarkdownString();
    tip.appendMarkdown(`**${n.kind_label || n.kind}**\n\n`);
    const summary = htmlToPlainText(
      n.content_html || n.content,
      this.client.getBaseUrl()
    );
    if (summary) {
      tip.appendMarkdown(`${summary}\n\n`);
    }
    if (n.topic) {
      tip.appendMarkdown(`主题：${n.topic.title}`);
    }
    item.tooltip = tip;

    item.command = {
      command: 'sbbbs.openNotification',
      title: '查看通知',
      arguments: [n],
    };

    return item;
  }

  public async openNotification(n: NotificationItem): Promise<void> {
    if (!this.readTracker.isRead(n)) {
      this.readTracker.markViewed(n.id);
      this.updateBadge();
      this._onDidChangeTreeData.fire();

      // Once all unread notifications have been viewed, sync read state to server
      // (sb.sb only exposes batch POST /api/v1/notifications/read/).
      if (this.serverUnreadCount > 0 && this.getEffectiveUnread() === 0) {
        this.client
          .markAllNotificationsRead()
          .then(() => {
            this.serverUnreadCount = 0;
            this.items = this.items.map((item) => ({ ...item, read: true }));
            this.readTracker.clear();
            this.updateBadge();
            this._onDidChangeTreeData.fire();
          })
          .catch(() => {
            // Keep local read state; will retry on next action/mark-all-read
          });
      }
    }

    if (n.topic?.id) {
      await vscode.commands.executeCommand('sbbbs.openTopic', n.topic.id, {
        replyId: n.topic.reply_id ?? undefined,
        replyNo: n.topic.reply_no ?? undefined,
        forceRefresh: true,
      });
      return;
    }

    const summary = htmlToPlainText(
      n.content_html || n.content,
      this.client.getBaseUrl()
    );
    await vscode.window.showInformationMessage(
      `[${n.kind_label || n.kind}] ${summary || '（无详细内容）'}`
    );
  }

  public async getChildren(): Promise<NotificationTreeNode[]> {
    const session = await this.client.getSession();
    this.signedIn = Boolean(session);
    if (!this.signedIn) {
      this.items = [];
      this.serverUnreadCount = 0;
      this.nextCursor = '';
      this.readTracker.setAccount('');
      this.updateBadge();
      return [{ kind: 'loginPrompt' }];
    }

    const acct = `${this.client.getBaseUrl()}|${
      session?.user?.uid ?? session?.user?.username ?? 'default'
    }`;
    this.readTracker.setAccount(acct);

    if (this.items.length === 0 && !this.loading) {
      await this.refresh({ silent: true });
    }

    if (this.items.length === 0) {
      return [{ kind: 'empty', label: '暂无通知' }];
    }

    const nodes: NotificationTreeNode[] = this.items.map((item) => ({
      kind: 'notification',
      item,
    }));
    if (this.nextCursor) {
      nodes.push({ kind: 'loadMore' });
    }
    return nodes;
  }

  public async refresh(opts?: {
    append?: boolean;
    silent?: boolean;
  }): Promise<void> {
    const session = await this.client.getSession();
    this.signedIn = Boolean(session);
    if (!this.signedIn) {
      this.items = [];
      this.serverUnreadCount = 0;
      this.nextCursor = '';
      this.readTracker.clear();
      this.readTracker.setAccount('');
      this.updateBadge();
      this._onDidChangeTreeData.fire();
      return;
    }

    const acct = `${this.client.getBaseUrl()}|${
      session?.user?.uid ?? session?.user?.username ?? 'default'
    }`;
    this.readTracker.setAccount(acct);

    if (this.loading) {
      return;
    }
    this.loading = true;

    try {
      const res = await this.client.listNotifications({
        cursor: opts?.append ? this.nextCursor : undefined,
        limit: 30,
      });
      if (opts?.append) {
        const seen = new Set(this.items.map((i) => i.id));
        for (const n of res.notifications || []) {
          if (!seen.has(n.id)) {
            this.items.push(n);
            seen.add(n.id);
          }
        }
      } else {
        this.items = res.notifications || [];
      }
      this.serverUnreadCount = res.unread ?? 0;
      this.nextCursor = res.next || '';
      this.readTracker.pruneFromServer(this.items, this.serverUnreadCount);
    } catch (err) {
      if (!opts?.silent) {
        vscode.window.showErrorMessage(`获取通知失败：${formatUserError(err)}`);
      }
    } finally {
      this.loading = false;
      this.updateBadge();
      this._onDidChangeTreeData.fire();
    }
  }

  public async markAllRead(): Promise<void> {
    if (!(await this.client.isSignedIn())) {
      return;
    }
    try {
      await this.client.markAllNotificationsRead();
      this.serverUnreadCount = 0;
      this.items = this.items.map((n) => ({ ...n, read: true }));
      this.readTracker.clear();
      this.updateBadge();
      this._onDidChangeTreeData.fire();
      vscode.window.showInformationMessage('已将全部通知标为已读。');
    } catch (err) {
      vscode.window.showErrorMessage(`标记已读失败：${formatUserError(err)}`);
    }
  }

  public dispose(): void {
    this._onDidChangeTreeData.dispose();
  }
}
