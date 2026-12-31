import { execFile } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as http from 'node:http';
import { SbbbsConfig, normalizeBaseUrl } from './config';
import { SbbbsApiError } from './errors';
import { SessionStore } from './sessionStore';
import {
  OidcDiscoveryDocument,
  OidcSession,
  OidcTokenResponse,
  OidcUserInfo,
} from './types';

export type FetchLike = typeof fetch;

export interface PkcePair {
  verifier: string;
  challenge: string;
  state: string;
}

const discoveryCache = new Map<string, { doc: OidcDiscoveryDocument; at: number }>();
const DISCOVERY_TTL_MS = 10 * 60 * 1000;
const HTTP_TIMEOUT_MS = 20_000;

function createTimeoutSignal(parent?: AbortSignal, ms = HTTP_TIMEOUT_MS): AbortSignal {
  const timeout = AbortSignal.timeout(ms);
  return parent ? AbortSignal.any([parent, timeout]) : timeout;
}

export function base64UrlEncode(buf: Buffer): string {
  return buf
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

export function generatePkcePair(): PkcePair {
  const verifier = base64UrlEncode(crypto.randomBytes(32));
  const challenge = base64UrlEncode(
    crypto.createHash('sha256').update(verifier, 'ascii').digest()
  );
  const state = base64UrlEncode(crypto.randomBytes(24));
  return { verifier, challenge, state };
}

export function clearDiscoveryCache(): void {
  discoveryCache.clear();
}

export async function discoverOidc(
  baseUrl: string,
  fetchFn: FetchLike = fetch,
  options?: { signal?: AbortSignal; onLog?: (msg: string) => void }
): Promise<OidcDiscoveryDocument> {
  const normalized = normalizeBaseUrl(baseUrl);
  const cached = discoveryCache.get(normalized);
  if (cached && Date.now() - cached.at < DISCOVERY_TTL_MS) {
    return cached.doc;
  }

  const url = `${normalized}/.well-known/openid-configuration`;
  try {
    const res = await fetchFn(url, {
      headers: { Accept: 'application/json' },
      signal: createTimeoutSignal(options?.signal, 12_000),
    });
    if (!res.ok) {
      throw new SbbbsApiError(
        res.status,
        'oidc_discovery_failed',
        `获取 OIDC 发现文档失败（HTTP ${res.status}）`
      );
    }
    const doc = (await res.json()) as OidcDiscoveryDocument;
    if (!doc.authorization_endpoint || !doc.token_endpoint) {
      throw new SbbbsApiError(
        500,
        'oidc_discovery_invalid',
        'OIDC 发现文档缺少 authorization_endpoint 或 token_endpoint'
      );
    }
    discoveryCache.set(normalized, { doc, at: Date.now() });
    return doc;
  } catch (err) {
    if (options?.signal?.aborted) {
      throw new Error('已取消 OIDC 登录');
    }
    // For official sb.sb, fall back to verified standard endpoints if discovery transiently fails
    if (normalized === 'https://sb.sb') {
      options?.onLog?.(
        `获取 OIDC 发现文档失败，回退至 sb.sb 官方默认端点: ${
          err instanceof Error ? err.message : String(err)
        }`
      );
      const fallbackDoc: OidcDiscoveryDocument = {
        issuer: 'https://sb.sb/oidc',
        authorization_endpoint: 'https://sb.sb/oidc/authorize',
        token_endpoint: 'https://sb.sb/oidc/token',
        userinfo_endpoint: 'https://sb.sb/oidc/userinfo',
        revocation_endpoint: 'https://sb.sb/oidc/revoke',
        end_session_endpoint: 'https://sb.sb/oidc/logout',
        jwks_uri: 'https://sb.sb/oidc/keys',
      };
      return fallbackDoc;
    }
    throw err;
  }
}

export function buildAuthorizationUrl(
  discovery: OidcDiscoveryDocument,
  params: {
    clientId: string;
    redirectUri: string;
    scopes: string;
    state: string;
    codeChallenge: string;
  }
): string {
  const queryParts: Array<[string, string]> = [
    ['response_type', 'code'],
    ['client_id', params.clientId],
    ['redirect_uri', params.redirectUri],
    ['scope', params.scopes],
    ['state', params.state],
    ['code_challenge', params.codeChallenge],
    ['code_challenge_method', 'S256'],
  ];
  const encodedQuery = queryParts
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
  const sep = discovery.authorization_endpoint.includes('?') ? '&' : '?';
  return `${discovery.authorization_endpoint}${sep}${encodedQuery}`;
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderCallbackPage(ok: boolean, title: string, detail: string): string {
  const accent = ok ? '#2b6cb0' : '#c53030';
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>
    body { font-family: system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; background: #f8f6f1; color: #2c2925; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; }
    .card { background: #fff; border: 1px solid #e4dfd3; border-radius: 8px; padding: 28px 32px; max-width: 460px; box-shadow: 0 8px 24px rgba(0,0,0,.06); }
    h1 { margin: 0 0 12px; font-size: 20px; color: ${accent}; }
    p { margin: 0; line-height: 1.6; color: #5d584f; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeHtml(detail)}</p>
  </div>
</body>
</html>`;
}

export interface LoopbackCallbackHandle {
  /** Local `/start` URL that 302-redirects to the exact OIDC authorize URL (avoids VS Code / OS URL double-encoding). */
  startUrl: string;
  waitForCode: () => Promise<string>;
  close: () => void;
}

export async function startLoopbackCallbackServer(
  redirectUri: string,
  expectedState: string,
  authUrl: string,
  timeoutMs = 180_000,
  signal?: AbortSignal,
  callbacks?: {
    onBrowserStarted?: () => void;
    onLog?: (msg: string) => void;
  }
): Promise<LoopbackCallbackHandle> {
  let parsed: URL;
  try {
    parsed = new URL(redirectUri);
  } catch {
    throw new Error(`无效的回调地址 redirectUri：${redirectUri}`);
  }

  if (
    parsed.protocol !== 'http:' ||
    (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost')
  ) {
    throw new Error(
      `本机 OIDC 登录要求回环回调地址（http://127.0.0.1:<端口>/... 或 http://localhost:<端口>/...），当前为：${redirectUri}`
    );
  }

  const port = Number(parsed.port || 80);
  const expectedPath = (parsed.pathname || '/').replace(/\/+$/, '') || '/';
  const startPath = expectedPath === '/start' ? '/oidc-start' : '/start';
  const startUrl = `http://${parsed.hostname}:${port}${startPath}`;

  let resolveCode!: (code: string) => void;
  let rejectCode!: (err: Error) => void;
  const codePromise = new Promise<string>((resolve, reject) => {
    resolveCode = resolve;
    rejectCode = reject;
  });

  let settled = false;
  let timer: NodeJS.Timeout | undefined;

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', `http://${parsed.host}`);
    const reqPath = reqUrl.pathname.replace(/\/+$/, '') || '/';
    callbacks?.onLog?.(`回调服务收到请求: ${req.method} ${reqUrl.pathname}`);

    if (reqPath === startPath) {
      callbacks?.onBrowserStarted?.();
      res.writeHead(302, {
        Location: authUrl,
        'Cache-Control': 'no-store',
        Connection: 'close',
      });
      res.end();
      return;
    }

    if (reqPath !== expectedPath) {
      res.writeHead(404, {
        'Content-Type': 'text/plain; charset=utf-8',
        Connection: 'close',
      });
      res.end('Not Found');
      return;
    }

    const errCode = reqUrl.searchParams.get('error');
    const errDesc = reqUrl.searchParams.get('error_description');
    const state = reqUrl.searchParams.get('state');
    const code = reqUrl.searchParams.get('code');

    if (errCode) {
      const msg = errDesc || `授权被拒绝（${errCode}）`;
      res.writeHead(400, {
        'Content-Type': 'text/html; charset=utf-8',
        Connection: 'close',
      });
      res.end(renderCallbackPage(false, '烧饼论坛授权失败', msg));
      if (!settled) {
        settled = true;
        cleanup();
        rejectCode(new SbbbsApiError(400, errCode, msg));
      }
      return;
    }

    if (!state || state !== expectedState) {
      const msg = '回调 state 校验失败，可能已被篡改或已过期，请重试登录。';
      res.writeHead(400, {
        'Content-Type': 'text/html; charset=utf-8',
        Connection: 'close',
      });
      res.end(renderCallbackPage(false, '状态校验失败', msg));
      if (!settled) {
        settled = true;
        cleanup();
        rejectCode(new Error(msg));
      }
      return;
    }

    if (!code) {
      const msg = '回调缺少授权码 code。';
      res.writeHead(400, {
        'Content-Type': 'text/html; charset=utf-8',
        Connection: 'close',
      });
      res.end(renderCallbackPage(false, '缺少授权码', msg));
      if (!settled) {
        settled = true;
        cleanup();
        rejectCode(new Error(msg));
      }
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      Connection: 'close',
    });
    res.end(
      renderCallbackPage(
        true,
        '烧饼论坛登录成功',
        '授权已完成，现在可以关闭此标签页并返回 VS Code 或终端继续使用。'
      )
    );

    if (!settled) {
      settled = true;
      cleanup();
      resolveCode(code);
    }
  });

  const onAbort = (): void => {
    if (!settled) {
      settled = true;
      cleanup();
      rejectCode(new Error('已取消 OIDC 登录'));
    }
  };

  const cleanup = (): void => {
    if (timer) {
      clearTimeout(timer);
      timer = undefined;
    }
    if (signal) {
      signal.removeEventListener('abort', onAbort);
    }
    try {
      server.close();
      server.closeAllConnections?.();
    } catch {
      // ignore
    }
  };

  if (signal) {
    if (signal.aborted) {
      throw new Error('已取消 OIDC 登录');
    }
    signal.addEventListener('abort', onAbort, { once: true });
  }

  await new Promise<void>((resolve, reject) => {
    server.once('error', (err) => {
      cleanup();
      const e = err as NodeJS.ErrnoException;
      if (e.code === 'EADDRINUSE') {
        reject(
          new Error(
            `本地回调端口 ${port} 已被占用，请关闭占用进程或修改 sbbbs.oidc.redirectUri 端口后重试。`
          )
        );
      } else {
        reject(err);
      }
    });
    server.listen(port, parsed.hostname, () => resolve());
  });

  timer = setTimeout(() => {
    if (!settled) {
      settled = true;
      cleanup();
      rejectCode(new Error('等待浏览器完成 OIDC 授权超时，请重新发起登录。'));
    }
  }, timeoutMs);

  return {
    startUrl,
    waitForCode: () => codePromise,
    close: () => {
      if (!settled) {
        settled = true;
        cleanup();
        rejectCode(new Error('登录回调服务已关闭'));
      }
    },
  };
}

async function postFormEndpoint<T>(
  endpoint: string,
  form: Record<string, string>,
  fetchFn: FetchLike
): Promise<T> {
  const body = new URLSearchParams(form);
  const res = await fetchFn(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: body.toString(),
    signal: createTimeoutSignal(),
  });

  const text = await res.text();
  let json: Record<string, unknown> = {};
  if (text) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      // Non-JSON response
    }
  }

  if (!res.ok) {
    const code =
      typeof json.error === 'string' ? json.error : `http_${res.status}`;
    const desc =
      typeof json.error_description === 'string'
        ? json.error_description
        : text || `OIDC 请求失败（HTTP ${res.status}）`;
    throw new SbbbsApiError(res.status, code, desc, { raw: json });
  }

  return json as T;
}

export async function exchangeAuthorizationCode(
  discovery: OidcDiscoveryDocument,
  params: {
    code: string;
    redirectUri: string;
    clientId: string;
    clientSecret?: string;
    codeVerifier: string;
  },
  fetchFn: FetchLike = fetch
): Promise<OidcTokenResponse> {
  const form: Record<string, string> = {
    grant_type: 'authorization_code',
    code: params.code,
    redirect_uri: params.redirectUri,
    client_id: params.clientId,
    code_verifier: params.codeVerifier,
  };
  if (params.clientSecret) {
    form.client_secret = params.clientSecret;
  }
  return postFormEndpoint<OidcTokenResponse>(
    discovery.token_endpoint,
    form,
    fetchFn
  );
}

export async function refreshOidcToken(
  discovery: OidcDiscoveryDocument,
  params: {
    refreshToken: string;
    clientId: string;
    clientSecret?: string;
  },
  fetchFn: FetchLike = fetch
): Promise<OidcTokenResponse> {
  const form: Record<string, string> = {
    grant_type: 'refresh_token',
    refresh_token: params.refreshToken,
    client_id: params.clientId,
  };
  if (params.clientSecret) {
    form.client_secret = params.clientSecret;
  }
  return postFormEndpoint<OidcTokenResponse>(
    discovery.token_endpoint,
    form,
    fetchFn
  );
}

export async function revokeOidcToken(
  discovery: OidcDiscoveryDocument,
  params: {
    token: string;
    tokenTypeHint?: 'refresh_token' | 'access_token';
    clientId: string;
    clientSecret?: string;
  },
  fetchFn: FetchLike = fetch
): Promise<void> {
  if (!discovery.revocation_endpoint) {
    return;
  }
  const form: Record<string, string> = {
    token: params.token,
    client_id: params.clientId,
  };
  if (params.tokenTypeHint) {
    form.token_type_hint = params.tokenTypeHint;
  }
  if (params.clientSecret) {
    form.client_secret = params.clientSecret;
  }
  try {
    await postFormEndpoint<Record<string, unknown>>(
      discovery.revocation_endpoint,
      form,
      fetchFn
    );
  } catch {
    // Best effort on logout; local session will still be cleared.
  }
}

export async function fetchOidcUserInfo(
  discovery: OidcDiscoveryDocument,
  accessToken: string,
  fetchFn: FetchLike = fetch
): Promise<OidcUserInfo | null> {
  if (!discovery.userinfo_endpoint) {
    return null;
  }
  const res = await fetchFn(discovery.userinfo_endpoint, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
    signal: createTimeoutSignal(),
  });
  if (!res.ok) {
    return null;
  }
  return (await res.json()) as OidcUserInfo;
}

export async function performOidcLogin(
  config: SbbbsConfig,
  store: SessionStore,
  openBrowser: (url: string) => Promise<void> | void,
  options?: {
    fetchFn?: FetchLike;
    signal?: AbortSignal;
    timeoutMs?: number;
    onProgress?: (message: string) => void;
    onLog?: (message: string) => void;
  }
): Promise<OidcSession> {
  if (!config.clientId) {
    throw new Error(
      '尚未配置 OIDC client_id。请先在论坛「个人设置 → 开发者应用」创建公开客户端（勾选 api:read / api:write，回调填 ' +
        config.redirectUri +
        '），再配置 sbbbs.oidc.clientId。'
    );
  }

  const fetchFn = options?.fetchFn ?? fetch;
  const log = options?.onLog;
  const progress = options?.onProgress;

  progress?.('正在获取论坛 OIDC 发现文档…');
  log?.(`请求 OIDC 发现文档: ${config.baseUrl}/.well-known/openid-configuration`);
  const discovery = await discoverOidc(config.baseUrl, fetchFn, {
    signal: options?.signal,
    onLog: log,
  });

  const pkce = generatePkcePair();
  const authUrl = buildAuthorizationUrl(discovery, {
    clientId: config.clientId,
    redirectUri: config.redirectUri,
    scopes: config.scopes,
    state: pkce.state,
    codeChallenge: pkce.challenge,
  });

  progress?.(`正在启动本地回调服务 (${config.redirectUri})…`);
  const handle = await startLoopbackCallbackServer(
    config.redirectUri,
    pkce.state,
    authUrl,
    options?.timeoutMs ?? 180_000,
    options?.signal,
    {
      onBrowserStarted: () => {
        progress?.('浏览器已打开烧饼论坛授权页，请点击「同意授权」…');
      },
      onLog: log,
    }
  );
  log?.(`本地回调服务已启动，入口地址: ${handle.startUrl}`);
  log?.(`目标授权地址: ${authUrl}`);

  try {
    progress?.('正在打开浏览器进行 OIDC 授权…');
    // Open local /start URL so VS Code Uri.parse / OS shell never double-encodes redirect_uri!
    await openBrowser(handle.startUrl);
    const code = await handle.waitForCode();

    progress?.('已收到授权回调，正在换取访问令牌…');
    log?.('收到授权码 code，开始请求 token_endpoint');
    const tokenRes = await exchangeAuthorizationCode(
      discovery,
      {
        code,
        redirectUri: config.redirectUri,
        clientId: config.clientId,
        clientSecret: config.clientSecret || undefined,
        codeVerifier: pkce.verifier,
      },
      fetchFn
    );

    const now = Date.now();
    const expiresInSec = tokenRes.expires_in ?? 900;
    progress?.('正在获取账号资料…');
    const userInfo = await fetchOidcUserInfo(
      discovery,
      tokenRes.access_token,
      fetchFn
    ).catch(() => null);

    const session: OidcSession = {
      baseUrl: normalizeBaseUrl(config.baseUrl),
      clientId: config.clientId,
      accessToken: tokenRes.access_token,
      refreshToken: tokenRes.refresh_token,
      idToken: tokenRes.id_token,
      scope: tokenRes.scope ?? config.scopes,
      expiresAt: now + expiresInSec * 1000,
      updatedAt: now,
      user: userInfo
        ? {
            sub: userInfo.sub,
            username:
              userInfo.preferred_username || userInfo.name || userInfo.sub,
          }
        : undefined,
    };

    await store.save(session);
    log?.(`OIDC 登录成功: user=${session.user?.username ?? '(unknown)'}, scope=${session.scope}`);
    return session;
  } catch (err) {
    handle.close();
    throw err;
  }
}

export function openSystemBrowser(url: string): Promise<void> {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return Promise.reject(new Error(`拒绝打开非 HTTP(S) 链接：${url}`));
  }

  return new Promise((resolve, reject) => {
    if (process.platform === 'win32') {
      // Use rundll32 url.dll,FileProtocolHandler to avoid cmd.exe '&' escaping issues in query strings!
      execFile(
        'rundll32.exe',
        ['url.dll,FileProtocolHandler', parsed.toString()],
        (err) => {
          if (err) {
            reject(err);
          } else {
            resolve();
          }
        }
      );
      return;
    }

    const cmd = process.platform === 'darwin' ? 'open' : 'xdg-open';
    execFile(cmd, [parsed.toString()], (err) => {
      if (err) {
        reject(err);
      } else {
        resolve();
      }
    });
  });
}
