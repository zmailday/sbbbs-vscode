import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

export interface SbbbsConfig {
  baseUrl: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  scopes: string;
  topicLayout: 'tree' | 'flat';
  hidePinnedTopics: boolean;
  pageSize: number;
  notificationPollSeconds: number;
  browserMode: 'external' | 'integrated';
  proxyUrl: string;
}

export const DEFAULT_CLIENT_ID = 'zbDiShXUYhS-Dj0YqqYuMCQGXOqISRI4DqfqIHGuZLw';

export const DEFAULT_CONFIG: SbbbsConfig = {
  baseUrl: 'https://sb.sb',
  clientId: DEFAULT_CLIENT_ID,
  clientSecret: '',
  redirectUri: 'http://127.0.0.1:17492/callback',
  scopes: 'openid profile api:read api:write offline_access',
  topicLayout: 'tree',
  hidePinnedTopics: false,
  pageSize: 30,
  notificationPollSeconds: 180,
  browserMode: 'external',
  proxyUrl: '',
};

export function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return DEFAULT_CONFIG.baseUrl;
  }
  return trimmed.replace(/\/+$/, '');
}

export function getConfigDir(): string {
  const envDir = process.env.SBBBS_CONFIG_DIR?.trim();
  if (envDir) {
    return envDir;
  }
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA;
    if (localAppData) {
      return path.join(localAppData, 'sbbbs-vscode');
    }
    return path.join(os.homedir(), '.sbbbs-vscode');
  }
  const xdg = process.env.XDG_CONFIG_HOME;
  if (xdg) {
    return path.join(xdg, 'sbbbs-vscode');
  }
  return path.join(os.homedir(), '.config', 'sbbbs-vscode');
}

export function ensureConfigDir(dir = getConfigDir()): string {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

export function getConfigFilePath(dir = getConfigDir()): string {
  return path.join(dir, 'config.json');
}

export function loadSharedConfig(dir = getConfigDir()): SbbbsConfig {
  let fileData: Partial<SbbbsConfig> = {};
  const configPath = getConfigFilePath(dir);
  try {
    if (fs.existsSync(configPath)) {
      const raw = fs.readFileSync(configPath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<SbbbsConfig>;
      if (parsed && typeof parsed === 'object') {
        fileData = parsed;
      }
    }
  } catch {
    // Ignore corrupted config file and fall back to defaults + env.
  }

  const merged: SbbbsConfig = {
    ...DEFAULT_CONFIG,
    ...fileData,
  };

  if (process.env.SBBBS_BASE_URL) {
    merged.baseUrl = process.env.SBBBS_BASE_URL;
  }
  if (process.env.SBBBS_CLIENT_ID) {
    merged.clientId = process.env.SBBBS_CLIENT_ID;
  }
  if (process.env.SBBBS_CLIENT_SECRET) {
    merged.clientSecret = process.env.SBBBS_CLIENT_SECRET;
  }
  if (process.env.SBBBS_REDIRECT_URI) {
    merged.redirectUri = process.env.SBBBS_REDIRECT_URI;
  }
  if (process.env.SBBBS_SCOPES) {
    merged.scopes = process.env.SBBBS_SCOPES;
  }
  if (process.env.SBBBS_PROXY_URL) {
    merged.proxyUrl = process.env.SBBBS_PROXY_URL;
  }

  merged.baseUrl = normalizeBaseUrl(merged.baseUrl);
  merged.clientId = (merged.clientId || DEFAULT_CLIENT_ID).trim();
  merged.clientSecret = (merged.clientSecret || '').trim();
  merged.proxyUrl = (merged.proxyUrl || '').trim();
  merged.redirectUri = (merged.redirectUri || DEFAULT_CONFIG.redirectUri).trim();
  merged.scopes = (merged.scopes || DEFAULT_CONFIG.scopes).trim();
  merged.topicLayout = merged.topicLayout === 'flat' ? 'flat' : 'tree';
  merged.hidePinnedTopics = Boolean(merged.hidePinnedTopics);
  merged.pageSize = Math.min(50, Math.max(10, Number(merged.pageSize) || 30));
  merged.notificationPollSeconds = Math.max(
    0,
    Number.isFinite(Number(merged.notificationPollSeconds))
      ? Number(merged.notificationPollSeconds)
      : 180
  );
  merged.browserMode =
    merged.browserMode === 'integrated' ? 'integrated' : 'external';

  return merged;
}

export function saveSharedConfig(
  patch: Partial<SbbbsConfig>,
  dir = getConfigDir()
): SbbbsConfig {
  ensureConfigDir(dir);
  const current = loadSharedConfig(dir);
  const next: SbbbsConfig = {
    ...current,
    ...patch,
    baseUrl: normalizeBaseUrl(patch.baseUrl ?? current.baseUrl),
  };
  const configPath = getConfigFilePath(dir);
  const tmpPath = `${configPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(next, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
  fs.renameSync(tmpPath, configPath);
  return next;
}
