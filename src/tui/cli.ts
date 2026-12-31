import { SbbbsClient } from '../core/client';
import {
  getConfigFilePath,
  loadSharedConfig,
  saveSharedConfig,
} from '../core/config';
import { formatUserError } from '../core/errors';
import { openSystemBrowser } from '../core/oidc';
import { FileSessionStore } from '../core/sessionStore';
import { SbbbsTuiApp } from './app';

function printHelp(): void {
  console.log(`烧饼论坛终端 TUI (sbbbs-tui)

用法:
  sbbbs-tui [选项]

选项:
  --topic <id>         启动后直接打开指定 ID 的贴子
  --base-url <url>     临时覆盖论坛地址（默认读取共享配置 https://sb.sb）
  --client-id <id>     保存并使用的 OIDC client_id
  --redirect-uri <uri> 保存并使用的 OIDC 回环回调地址
  --login              执行 OIDC 登录并退出
  --logout             退出当前 OIDC 登录并清除本地会话
  -h, --help           显示此帮助

配置文件路径: ${getConfigFilePath()}
`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let initialTopicId: number | undefined;
  let actionLogin = false;
  let actionLogout = false;
  const patch: Record<string, string> = {};

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-h' || a === '--help') {
      printHelp();
      return;
    }
    if (a === '--login') {
      actionLogin = true;
      continue;
    }
    if (a === '--logout') {
      actionLogout = true;
      continue;
    }
    if (a === '--topic' && args[i + 1]) {
      const id = Number(args[++i]);
      if (Number.isFinite(id) && id > 0) {
        initialTopicId = id;
      }
      continue;
    }
    if (a === '--base-url' && args[i + 1]) {
      patch.baseUrl = args[++i];
      continue;
    }
    if (a === '--client-id' && args[i + 1]) {
      patch.clientId = args[++i];
      continue;
    }
    if (a === '--redirect-uri' && args[i + 1]) {
      patch.redirectUri = args[++i];
      continue;
    }
  }

  let config = loadSharedConfig();
  if (Object.keys(patch).length > 0) {
    config = saveSharedConfig(patch);
  }

  const store = new FileSessionStore();
  const client = new SbbbsClient(config, { store });

  if (actionLogout) {
    await client.logout();
    console.log('已退出烧饼论坛 OIDC 登录。');
    return;
  }

  if (actionLogin) {
    try {
      console.log('正在打开系统浏览器完成 OIDC 授权…');
      const session = await client.login((url) => openSystemBrowser(url));
      console.log(
        `登录成功：${session.user?.username || '会员'}（会话已保存并与 VS Code 插件共享）`
      );
    } catch (err) {
      console.error(`登录失败：${formatUserError(err)}`);
      process.exitCode = 1;
    }
    return;
  }

  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.error('请在交互式终端（TTY）中运行 sbbbs-tui。');
    process.exitCode = 1;
    return;
  }

  const app = new SbbbsTuiApp(client, { initialTopicId });
  await app.start();
}

main().catch((err) => {
  console.error(formatUserError(err));
  process.exit(1);
});
