import * as vscode from 'vscode';
import {
  DEFAULT_CONFIG,
  SbbbsConfig,
  normalizeBaseUrl,
  saveSharedConfig,
} from '../core/config';

export function readVsCodeConfig(): SbbbsConfig {
  const cfg = vscode.workspace.getConfiguration('sbbbs');
  const rawBaseUrl = cfg.get<string>('baseUrl', DEFAULT_CONFIG.baseUrl);
  const rawPageSize = cfg.get<number>('pageSize', DEFAULT_CONFIG.pageSize);
  const rawPoll = cfg.get<number>(
    'notificationPollSeconds',
    DEFAULT_CONFIG.notificationPollSeconds
  );
  const layout = cfg.get<string>('topicLayout', DEFAULT_CONFIG.topicLayout);
  const browserMode = cfg.get<string>(
    'browserMode',
    DEFAULT_CONFIG.browserMode
  );

  const vsHttpProxy = (
    vscode.workspace.getConfiguration('http').get<string>('proxy', '') || ''
  ).trim();
  const explicitProxy = (cfg.get<string>('proxyUrl', '') || '').trim();

  return {
    baseUrl: normalizeBaseUrl(rawBaseUrl || DEFAULT_CONFIG.baseUrl),
    clientId: (
      cfg.get<string>('oidc.clientId', DEFAULT_CONFIG.clientId) ||
      DEFAULT_CONFIG.clientId
    ).trim(),
    clientSecret: (cfg.get<string>('oidc.clientSecret', '') || '').trim(),
    redirectUri: (
      cfg.get<string>('oidc.redirectUri', DEFAULT_CONFIG.redirectUri) ||
      DEFAULT_CONFIG.redirectUri
    ).trim(),
    scopes: (
      cfg.get<string>('oidc.scopes', DEFAULT_CONFIG.scopes) ||
      DEFAULT_CONFIG.scopes
    ).trim(),
    topicLayout: layout === 'flat' ? 'flat' : 'tree',
    hidePinnedTopics: Boolean(cfg.get<boolean>('hidePinnedTopics', false)),
    pageSize: Math.min(50, Math.max(10, Number(rawPageSize) || 30)),
    notificationPollSeconds: Math.max(0, Number(rawPoll) || 0),
    browserMode: browserMode === 'integrated' ? 'integrated' : 'external',
    proxyUrl: explicitProxy || vsHttpProxy,
  };
}

/**
 * Syncs VS Code settings into the shared config file so that both the
 * extension and the terminal TUI share the same OIDC client settings.
 */
export function syncConfigToSharedFile(): SbbbsConfig {
  const cfg = readVsCodeConfig();
  try {
    saveSharedConfig(cfg);
  } catch {
    // Non-fatal if shared dir cannot be written.
  }
  return cfg;
}

export async function ensureClientIdConfigured(
  current: SbbbsConfig
): Promise<SbbbsConfig | null> {
  if (current.clientId) {
    return current;
  }

  const action = await vscode.window.showInformationMessage(
    `尚未配置 OIDC client_id。请先在烧饼论坛「个人设置 → 开发者应用」创建一个公开客户端（回调地址填 ${current.redirectUri}，勾选 api:read 与 api:write），然后填入 client_id。`,
    '输入 client_id',
    '打开论坛开发者应用页',
    '打开插件设置'
  );

  if (action === '打开论坛开发者应用页') {
    await vscode.env.openExternal(
      vscode.Uri.parse(`${current.baseUrl}/settings/developer/`)
    );
    return null;
  }

  if (action === '打开插件设置') {
    await vscode.commands.executeCommand(
      'workbench.action.openSettings',
      'sbbbs.oidc'
    );
    return null;
  }

  if (action !== '输入 client_id') {
    return null;
  }

  const input = await vscode.window.showInputBox({
    title: '配置烧饼论坛 OIDC client_id',
    prompt: `请粘贴开发者应用中的 client_id（回调地址需登记为 ${current.redirectUri}）`,
    placeHolder: '例如：cli_xxxxxxxxxxxx',
    ignoreFocusOut: true,
    validateInput: (val) => (val.trim() ? null : 'client_id 不能为空'),
  });

  if (!input?.trim()) {
    return null;
  }

  const cfg = vscode.workspace.getConfiguration('sbbbs');
  await cfg.update(
    'oidc.clientId',
    input.trim(),
    vscode.ConfigurationTarget.Global
  );

  return syncConfigToSharedFile();
}
