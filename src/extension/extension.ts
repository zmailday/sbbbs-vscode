import * as path from 'node:path';
import * as vscode from 'vscode';
import { SbbbsClient } from '../core/client';
import { formatUserError } from '../core/errors';
import { openUrlInBrowser } from './browserFallback';
import { DraftComposer } from './composer';
import {
  ensureClientIdConfigured,
  syncConfigToSharedFile,
} from './configBridge';
import { viewImageInVsCode } from './imageViewer';
import { NotificationTreeProvider } from './notificationTreeProvider';
import { ReplyCommentController } from './replyCommentController';
import {
  SBBBS_SCHEME,
  TopicDocumentProvider,
  parseTopicIdFromUri,
} from './topicDocumentProvider';
import { TopicTreeNode, TopicTreeProvider } from './topicTreeProvider';

export function activate(context: vscode.ExtensionContext): void {
  const output = vscode.window.createOutputChannel('烧饼论坛');
  context.subscriptions.push(output);
  const initialConfig = syncConfigToSharedFile();

  const statusBar = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Right,
    90
  );
  statusBar.command = 'sbbbs.refreshNotifications';
  statusBar.show();
  context.subscriptions.push(statusBar);

  const updateAuthContext = async (
    signedIn: boolean,
    unread = 0
  ): Promise<void> => {
    await vscode.commands.executeCommand('setContext', 'sbbbs.signedIn', signedIn);
    if (!signedIn) {
      statusBar.text = '$(comment-discussion) 烧饼 (访客)';
      statusBar.tooltip = '烧饼论坛（未登录，点击可查看或登录）';
      statusBar.command = 'sbbbs.login';
    } else if (unread > 0) {
      statusBar.text = `$(bell-dot) 烧饼 (${unread})`;
      statusBar.tooltip = `烧饼论坛 · ${unread} 条未读通知（点击刷新）`;
      statusBar.command = 'sbbbs.refreshNotifications';
    } else {
      statusBar.text = '$(comment-discussion) 烧饼';
      statusBar.tooltip = '烧饼论坛 · 无未读通知（点击刷新）';
      statusBar.command = 'sbbbs.refreshNotifications';
    }
  };

  let notificationsProvider!: NotificationTreeProvider;
  let topicTreeProvider!: TopicTreeProvider;
  let topicDocs!: TopicDocumentProvider;

  const client = new SbbbsClient(initialConfig, {
    onLog: (msg) => output.appendLine(`[${new Date().toISOString()}] ${msg}`),
    onSessionChange: (session) => {
      void updateAuthContext(Boolean(session));
      if (notificationsProvider) {
        void notificationsProvider.refresh({ silent: true });
      }
      if (topicTreeProvider) {
        void topicTreeProvider.refresh();
      }
      if (topicDocs) {
        void topicDocs.refreshOpenTopics();
      }
    },
  });

  topicDocs = new TopicDocumentProvider(client);
  topicTreeProvider = new TopicTreeProvider(client);
  notificationsProvider = new NotificationTreeProvider(
    client,
    (unread, signedIn) => {
      void updateAuthContext(signedIn, unread);
    }
  );

  const commentController = new ReplyCommentController(
    client,
    topicDocs,
    () => {
      void topicTreeProvider.refresh();
    }
  );

  const composer = new DraftComposer(
    client,
    topicDocs,
    () => {
      void topicTreeProvider.refresh();
    },
    () => {
      void topicTreeProvider.refresh();
    }
  );

  // Register providers & views
  const topicTreeView = vscode.window.createTreeView('sbbbs.topics', {
    treeDataProvider: topicTreeProvider,
    showCollapseAll: false,
  });
  topicTreeProvider.attachView(topicTreeView);

  const notificationTreeView = vscode.window.createTreeView(
    'sbbbs.notifications',
    {
      treeDataProvider: notificationsProvider,
      showCollapseAll: false,
    }
  );
  notificationsProvider.attachView(notificationTreeView);

  context.subscriptions.push(
    topicTreeView,
    notificationTreeView,
    topicDocs,
    topicTreeProvider,
    notificationsProvider,
    commentController,
    composer,
    vscode.workspace.registerTextDocumentContentProvider(
      SBBBS_SCHEME,
      topicDocs
    ),
    vscode.languages.registerCodeLensProvider(
      { scheme: SBBBS_SCHEME },
      topicDocs
    ),
    vscode.languages.registerDocumentLinkProvider(
      { scheme: SBBBS_SCHEME },
      topicDocs
    ),
    vscode.languages.registerCodeLensProvider(
      { scheme: 'file', language: 'markdown' },
      composer
    )
  );

  // Poll notifications gently (respecting sb.sb rate limits)
  let pollTimer: NodeJS.Timeout | undefined;
  const resetPollTimer = (): void => {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = undefined;
    }
    const seconds = client.getConfig().notificationPollSeconds;
    if (seconds > 0) {
      const intervalMs = Math.max(60, seconds) * 1000;
      pollTimer = setInterval(() => {
        void notificationsProvider.refresh({ silent: true });
      }, intervalMs);
    }
  };
  resetPollTimer();
  context.subscriptions.push({
    dispose: () => {
      if (pollTimer) {
        clearInterval(pollTimer);
      }
    },
  });

  // React to VS Code configuration changes
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (!e.affectsConfiguration('sbbbs')) {
        return;
      }
      const next = syncConfigToSharedFile();
      client.updateConfig(next);
      resetPollTimer();
      void topicTreeProvider.refresh();
    })
  );

  // Initial auth status check
  void (async () => {
    const signedIn = await client.isSignedIn();
    await updateAuthContext(signedIn);
    if (signedIn) {
      void notificationsProvider.refresh({ silent: true });
    }
  })();

  // Register commands
  context.subscriptions.push(
    vscode.commands.registerCommand('sbbbs.login', async () => {
      const cfg = await ensureClientIdConfigured(syncConfigToSharedFile());
      if (!cfg) {
        return;
      }
      client.updateConfig(cfg);

      const abort = new AbortController();
      let lastStartUrl = '';
      try {
        const session = await vscode.window.withProgress(
          {
            location: vscode.ProgressLocation.Notification,
            title: '烧饼论坛 OIDC 登录',
            cancellable: true,
          },
          (progress, token) => {
            token.onCancellationRequested(() => abort.abort());
            return client.login(
              async (url) => {
                lastStartUrl = url;
                const opened = await vscode.env.openExternal(
                  vscode.Uri.parse(url)
                );
                if (!opened) {
                  throw new Error(
                    `未能打开浏览器（可能取消了打开外部链接弹窗）。你也可以手动访问：${url}`
                  );
                }
              },
              {
                signal: abort.signal,
                onProgress: (message) => progress.report({ message }),
                onLog: (msg) =>
                  output.appendLine(`[${new Date().toISOString()}] ${msg}`),
              }
            );
          }
        );

        const who = session.user?.username || '会员';
        vscode.window.showInformationMessage(`烧饼论坛 OIDC 登录成功：${who}`);
      } catch (err) {
        const msg = formatUserError(err);
        output.appendLine(`[${new Date().toISOString()}] 登录失败: ${msg}`);
        const buttons = lastStartUrl
          ? ['查看日志', '复制登录链接']
          : ['查看日志'];
        const pick = await vscode.window.showErrorMessage(
          `登录失败：${msg}`,
          ...buttons
        );
        if (pick === '查看日志') {
          output.show(true);
        } else if (pick === '复制登录链接' && lastStartUrl) {
          await vscode.env.clipboard.writeText(lastStartUrl);
          vscode.window.showInformationMessage('已复制登录入口链接到剪贴板。');
        }
      }
    }),

    vscode.commands.registerCommand('sbbbs.logout', async () => {
      await client.logout();
      vscode.window.showInformationMessage('已退出烧饼论坛登录。');
    }),

    vscode.commands.registerCommand('sbbbs.showAccount', async () => {
      const session = await client.getSession();
      if (!session) {
        const pick = await vscode.window.showInformationMessage(
          '当前为访客模式（未登录，可浏览公开内容）。',
          'OIDC 登录'
        );
        if (pick === 'OIDC 登录') {
          await vscode.commands.executeCommand('sbbbs.login');
        }
        return;
      }

      try {
        const me = await client.getMe();
        const levelText =
          typeof me.level === 'number'
            ? `Lv.${me.level}${me.level_name ? ` (${me.level_name})` : ''}`
            : '';
        const info = [
          `账号：${me.username} (UID #${me.uid})`,
          levelText,
          `未读通知：${me.unread_notifications}`,
          `权限：${session.scope || '(未知)'}`,
        ]
          .filter(Boolean)
          .join(' | ');

        const pick = await vscode.window.showInformationMessage(
          info,
          '打开通知',
          '退出登录'
        );
        if (pick === '退出登录') {
          await vscode.commands.executeCommand('sbbbs.logout');
        } else if (pick === '打开通知') {
          await vscode.commands.executeCommand('sbbbs.notifications.focus');
        }
      } catch (err) {
        const pick = await vscode.window.showWarningMessage(
          `获取账号信息失败：${formatUserError(err)}`,
          '重新登录',
          '退出登录'
        );
        if (pick === '重新登录') {
          await vscode.commands.executeCommand('sbbbs.login');
        } else if (pick === '退出登录') {
          await vscode.commands.executeCommand('sbbbs.logout');
        }
      }
    }),

    vscode.commands.registerCommand('sbbbs.selectBoard', () =>
      topicTreeProvider.selectBoard()
    ),

    vscode.commands.registerCommand('sbbbs.switchSort', () =>
      topicTreeProvider.switchSort()
    ),

    vscode.commands.registerCommand('sbbbs.refreshTopics', () =>
      topicTreeProvider.refresh()
    ),

    vscode.commands.registerCommand('sbbbs.loadMoreTopics', () =>
      topicTreeProvider.loadMore()
    ),

    vscode.commands.registerCommand(
      'sbbbs.openTopic',
      async (
        topicId: number,
        opts?: { replyId?: number; replyNo?: number; forceRefresh?: boolean }
      ) => {
        if (typeof topicId !== 'number' || !Number.isFinite(topicId)) {
          return;
        }
        try {
          await vscode.window.withProgress(
            {
              location: vscode.ProgressLocation.Window,
              title: `烧饼论坛：正在加载主题 #${topicId}…`,
            },
            () => topicDocs.openTopic(topicId, opts)
          );
        } catch (err) {
          vscode.window.showErrorMessage(
            `打开贴子失败：${formatUserError(err)}`
          );
        }
      }
    ),

    vscode.commands.registerCommand('sbbbs.openTopicById', async () => {
      const input = await vscode.window.showInputBox({
        title: '按贴子 ID 打开',
        prompt: '请输入烧饼论坛主题 ID（或完整贴子链接）',
        placeHolder: '例如：1024 或 https://sb.sb/t/1024/',
      });
      if (!input?.trim()) {
        return;
      }
      const match = input.trim().match(/(?:\/t\/|^)(\d+)/);
      if (!match) {
        vscode.window.showWarningMessage('无法识别贴子 ID。');
        return;
      }
      await vscode.commands.executeCommand('sbbbs.openTopic', Number(match[1]), {
        forceRefresh: true,
      });
    }),

    vscode.commands.registerCommand(
      'sbbbs.refreshActiveTopic',
      async (topicIdArg?: number) => {
        const topicId =
          typeof topicIdArg === 'number'
            ? topicIdArg
            : topicDocs.getActiveTopicId();
        if (topicId === null) {
          return;
        }
        try {
          await topicDocs.loadTopic(topicId);
        } catch (err) {
          vscode.window.showErrorMessage(
            `刷新贴子失败：${formatUserError(err)}`
          );
        }
      }
    ),

    vscode.commands.registerCommand(
      'sbbbs.loadMoreReplies',
      async (topicIdArg?: number) => {
        const topicId =
          typeof topicIdArg === 'number'
            ? topicIdArg
            : topicDocs.getActiveTopicId();
        if (topicId === null) {
          return;
        }
        try {
          const loaded = await topicDocs.loadMoreReplies(topicId);
          if (!loaded) {
            vscode.window.showInformationMessage('已加载全部楼层。');
          }
        } catch (err) {
          vscode.window.showErrorMessage(
            `加载更多楼层失败：${formatUserError(err)}`
          );
        }
      }
    ),

    vscode.commands.registerCommand(
      'sbbbs.expandFloorReplies',
      async (topicId: number, floorNo: number) => {
        try {
          await topicDocs.expandFloorReplies(topicId, floorNo);
        } catch (err) {
          vscode.window.showErrorMessage(
            `展开楼中楼失败：${formatUserError(err)}`
          );
        }
      }
    ),

    vscode.commands.registerCommand(
      'sbbbs.replyTopic',
      async (args?: { topicId?: number; floorNo?: number; authorName?: string }) => {
        const target =
          args?.floorNo && args?.authorName
            ? { floorNo: args.floorNo, authorName: args.authorName }
            : undefined;
        await commentController.openReplyBox(args?.topicId, target);
      }
    ),

    vscode.commands.registerCommand(
      'sbbbs.replyTopicDraft',
      async (args?: { topicId?: number; floorNo?: number; authorName?: string }) => {
        await composer.openReplyDraft(args);
      }
    ),

    vscode.commands.registerCommand(
      'sbbbs.viewImage',
      async (imageUrl?: string) => {
        if (!imageUrl || typeof imageUrl !== 'string') {
          return;
        }
        await viewImageInVsCode(imageUrl, client);
      }
    ),

    vscode.commands.registerCommand(
      'sbbbs.submitCommentReply',
      (reply: vscode.CommentReply) => commentController.submitReply(reply)
    ),

    vscode.commands.registerCommand(
      'sbbbs.cancelCommentReply',
      (reply: vscode.CommentReply) => commentController.cancelReply(reply)
    ),

    vscode.commands.registerCommand('sbbbs.newTopic', () =>
      composer.openNewTopicDraft()
    ),

    vscode.commands.registerCommand('sbbbs.publishDraft', (uri?: vscode.Uri) =>
      composer.publishDraft(uri)
    ),

    vscode.commands.registerCommand(
      'sbbbs.openNotification',
      (item) => notificationsProvider.openNotification(item)
    ),

    vscode.commands.registerCommand(
      'sbbbs.refreshNotifications',
      (append?: boolean) =>
        vscode.window.withProgress(
          { location: { viewId: 'sbbbs.notifications' } },
          () => notificationsProvider.refresh({ append: append === true })
        )
    ),

    vscode.commands.registerCommand('sbbbs.markAllNotificationsRead', () =>
      notificationsProvider.markAllRead()
    ),

    vscode.commands.registerCommand(
      'sbbbs.openInBrowser',
      async (
        arg?:
          | TopicTreeNode
          | { url?: string; topicId?: number }
          | vscode.Uri
      ) => {
        let relUrl = '';
        if (arg && typeof arg === 'object' && 'kind' in arg && arg.kind === 'topic') {
          relUrl = arg.topic.url || `/t/${arg.topic.id}/`;
        } else if (arg instanceof vscode.Uri) {
          const id = parseTopicIdFromUri(arg);
          if (id !== null) {
            relUrl = topicDocs.getEntry(id)?.state.detail.url || `/t/${id}/`;
          }
        } else if (arg && typeof arg === 'object' && ('url' in arg || 'topicId' in arg)) {
          relUrl =
            arg.url || (arg.topicId ? `/t/${arg.topicId}/` : '');
        } else {
          const activeId = topicDocs.getActiveTopicId();
          if (activeId !== null) {
            relUrl =
              topicDocs.getEntry(activeId)?.state.detail.url || `/t/${activeId}/`;
          }
        }

        const fullUrl = client.resolveWebUrl(relUrl || '/');
        await openUrlInBrowser(fullUrl, client.getConfig());
      }
    ),

    vscode.commands.registerCommand('sbbbs.openTui', () => {
      syncConfigToSharedFile();
      const tuiScript = path.join(context.extensionPath, 'dist', 'tui.js');
      const existing = vscode.window.terminals.find(
        (t) => t.name === '烧饼论坛 TUI'
      );
      if (existing) {
        existing.show();
        return;
      }
      const terminal = vscode.window.createTerminal({
        name: '烧饼论坛 TUI',
      });
      terminal.show();
      terminal.sendText(`node "${tuiScript}"`);
    })
  );
}

export function deactivate(): void {
  // Disposables are cleaned up automatically by VS Code.
}
