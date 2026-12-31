import * as vscode from 'vscode';
import { SbbbsClient } from '../core/client';
import { formatUserError } from '../core/errors';
import {
  formatAuthorName,
  formatRelativeTime,
  formatTopicBadges,
} from '../core/format';
import {
  ForumInfo,
  TopicKindFilter,
  TopicSort,
  TopicSummary,
} from '../core/types';

export type TopicTreeNode =
  | { kind: 'topic'; topic: TopicSummary }
  | { kind: 'loadMore' }
  | { kind: 'message'; label: string; detail?: string };

export class TopicTreeProvider
  implements vscode.TreeDataProvider<TopicTreeNode>
{
  private readonly _onDidChangeTreeData =
    new vscode.EventEmitter<TopicTreeNode | undefined | void>();
  public readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  private topics: TopicSummary[] = [];
  private nextCursor = '';
  private currentForumSlug = '';
  private currentForumName = '全部版块';
  private currentKind: TopicKindFilter = '';
  private currentSort: TopicSort = 'comment';
  private loading = false;
  private lastError = '';
  private treeView?: vscode.TreeView<TopicTreeNode>;

  constructor(private readonly client: SbbbsClient) {}

  public attachView(view: vscode.TreeView<TopicTreeNode>): void {
    this.treeView = view;
    this.updateViewDescription();
  }

  private updateViewDescription(): void {
    if (!this.treeView) {
      return;
    }
    if (this.currentKind === 'hot') {
      this.treeView.description = '今日热议';
      return;
    }
    const sortText = this.currentSort === 'post' ? '最新发布' : '最新回复';
    this.treeView.description = `${this.currentForumName} · ${sortText}`;
  }

  public getTreeItem(element: TopicTreeNode): vscode.TreeItem {
    if (element.kind === 'message') {
      const item = new vscode.TreeItem(
        element.label,
        vscode.TreeItemCollapsibleState.None
      );
      item.description = element.detail;
      item.iconPath = new vscode.ThemeIcon('info');
      return item;
    }

    if (element.kind === 'loadMore') {
      const item = new vscode.TreeItem(
        '加载更多贴子…',
        vscode.TreeItemCollapsibleState.None
      );
      item.iconPath = new vscode.ThemeIcon('chevron-down');
      item.command = {
        command: 'sbbbs.loadMoreTopics',
        title: '加载更多贴子',
      };
      return item;
    }

    const { topic } = element;
    const badges = formatTopicBadges(topic);
    const prefix = badges.length > 0 ? `[${badges.join('][')}] ` : '';
    const item = new vscode.TreeItem(
      `${prefix}${topic.title}`,
      vscode.TreeItemCollapsibleState.None
    );

    const author = formatAuthorName(topic.author);
    const when = formatRelativeTime(topic.last_reply_at || topic.created_at);
    const forumHint = !this.currentForumSlug ? `${topic.forum.name} · ` : '';
    item.description = `${forumHint}${author} · ${topic.reply_count}回 · ${when}`;
    item.contextValue = 'topic';

    if (topic.pinned_here || topic.pinned) {
      item.iconPath = new vscode.ThemeIcon('pin');
    } else if (topic.closed) {
      item.iconPath = new vscode.ThemeIcon('lock');
    } else if (topic.featured) {
      item.iconPath = new vscode.ThemeIcon('star-full');
    } else {
      item.iconPath = new vscode.ThemeIcon('comment-discussion');
    }

    const tip = new vscode.MarkdownString();
    tip.appendMarkdown(`**${topic.title}**\n\n`);
    tip.appendMarkdown(
      `版块：${topic.forum.name} | 作者：${author} | 回复：${topic.reply_count} | 浏览：${topic.view_count}\n\n`
    );
    tip.appendMarkdown(`最后活跃：${when}`);
    item.tooltip = tip;

    item.command = {
      command: 'sbbbs.openTopic',
      title: '打开贴子详情',
      arguments: [topic.id],
    };

    return item;
  }

  public async getChildren(): Promise<TopicTreeNode[]> {
    if (this.loading && this.topics.length === 0) {
      return [{ kind: 'message', label: '正在加载贴子列表…' }];
    }

    if (this.lastError && this.topics.length === 0) {
      return [
        {
          kind: 'message',
          label: '加载失败，请点击右上角刷新',
          detail: this.lastError,
        },
      ];
    }

    if (this.topics.length === 0 && !this.loading) {
      await this.refresh();
    }

    if (this.lastError && this.topics.length === 0) {
      return [
        {
          kind: 'message',
          label: '加载失败，请点击右上角刷新',
          detail: this.lastError,
        },
      ];
    }

    const hidePinned = this.client.getConfig().hidePinnedTopics;
    const filtered = hidePinned
      ? this.topics.filter((t) => !t.pinned_here)
      : this.topics;

    const nodes: TopicTreeNode[] = filtered.map((topic) => ({
      kind: 'topic',
      topic,
    }));

    if (nodes.length === 0) {
      nodes.push({ kind: 'message', label: '当前版块暂无贴子' });
    } else if (this.nextCursor) {
      nodes.push({ kind: 'loadMore' });
    }

    return nodes;
  }

  public async refresh(): Promise<void> {
    this.loading = true;
    this.lastError = '';
    this.updateViewDescription();
    this._onDidChangeTreeData.fire();

    try {
      const res = await this.client.listTopics({
        forum: this.currentForumSlug || undefined,
        sort: this.currentKind === 'hot' ? undefined : this.currentSort,
        kind: this.currentKind || undefined,
      });
      this.topics = res.topics || [];
      this.nextCursor = res.next || '';
      if (res.sort) {
        this.currentSort = res.sort;
      }
    } catch (err) {
      this.lastError = formatUserError(err);
      vscode.window.showErrorMessage(`加载贴子列表失败：${this.lastError}`);
    } finally {
      this.loading = false;
      this.updateViewDescription();
      this._onDidChangeTreeData.fire();
    }
  }

  public async loadMore(): Promise<void> {
    if (this.loading || !this.nextCursor) {
      return;
    }
    this.loading = true;
    try {
      const res = await this.client.listTopics({
        forum: this.currentForumSlug || undefined,
        sort: this.currentKind === 'hot' ? undefined : this.currentSort,
        kind: this.currentKind || undefined,
        cursor: this.nextCursor,
      });
      const seen = new Set(this.topics.map((t) => t.id));
      for (const topic of res.topics || []) {
        if (!seen.has(topic.id)) {
          this.topics.push(topic);
          seen.add(topic.id);
        }
      }
      this.nextCursor = res.next || '';
    } catch (err) {
      vscode.window.showErrorMessage(`加载更多失败：${formatUserError(err)}`);
    } finally {
      this.loading = false;
      this._onDidChangeTreeData.fire();
    }
  }

  public async selectBoard(): Promise<void> {
    let forums: ForumInfo[] = [];
    try {
      const site = await this.client.getSite();
      forums = site.forums || [];
    } catch (err) {
      vscode.window.showErrorMessage(`获取版块列表失败：${formatUserError(err)}`);
      return;
    }

    interface BoardPick extends vscode.QuickPickItem {
      slug: string;
      name: string;
      topicKind: TopicKindFilter;
    }

    const picks: BoardPick[] = [
      {
        label: '$(home) 全部版块',
        description: '首页全站主题',
        slug: '',
        name: '全部版块',
        topicKind: '',
      },
      {
        label: '$(flame) 今日热议',
        description: '当天回复最多的 30 个主题',
        slug: '',
        name: '今日热议',
        topicKind: 'hot',
      },
      ...forums.map((f) => ({
        label: f.name,
        description: `/${f.slug}`,
        detail: f.description || undefined,
        slug: f.slug,
        name: f.name,
        topicKind: '' as TopicKindFilter,
      })),
    ];

    const selected = await vscode.window.showQuickPick(picks, {
      title: '烧饼论坛 · 切换版块',
      placeHolder: '选择要浏览的版块',
    });

    if (!selected) {
      return;
    }

    this.currentForumSlug = selected.slug;
    this.currentForumName = selected.name;
    this.currentKind = selected.topicKind;
    await this.refresh();
  }

  public async switchSort(): Promise<void> {
    const picks: Array<vscode.QuickPickItem & { sort: TopicSort }> = [
      {
        label: '按最后回复排序 (comment)',
        description: this.currentSort === 'comment' ? '当前' : undefined,
        sort: 'comment',
      },
      {
        label: '按发贴时间排序 (post)',
        description: this.currentSort === 'post' ? '当前' : undefined,
        sort: 'post',
      },
    ];
    const selected = await vscode.window.showQuickPick(picks, {
      title: '烧饼论坛 · 切换排序方式',
    });
    if (!selected) {
      return;
    }
    this.currentKind = '';
    this.currentSort = selected.sort;
    await this.refresh();
  }

  public dispose(): void {
    this._onDidChangeTreeData.dispose();
  }
}
