import { execFileSync } from 'node:child_process';
import * as http from 'node:http';
import * as net from 'node:net';
import * as stream from 'node:stream';
import * as tls from 'node:tls';
import * as zlib from 'node:zlib';

export type FetchLike = typeof fetch;
type FetchInput = Parameters<typeof fetch>[0];
type FetchHeadersInit = NonNullable<RequestInit['headers']>;

export interface NodeHttpFetchOptions {
  proxyUrl?: string;
  timeoutMs?: number;
  onLog?: (msg: string) => void;
}

class DirectTlsAgent extends http.Agent {
  public readonly protocol = 'https:';

  constructor() {
    super({ keepAlive: false });
  }

  public override createConnection(
    opts: http.ClientRequestArgs & { servername?: string }
  ): tls.TLSSocket {
    const host = opts.host || opts.hostname || 'localhost';
    const port = Number(opts.port) || 443;
    const rawSocket = net.connect({ host, port, family: 4 });
    return tls.connect({
      socket: rawSocket,
      servername: opts.servername || host,
    });
  }
}

class DirectHttpAgent extends http.Agent {
  constructor() {
    super({ keepAlive: false });
  }
}

class HttpConnectTlsAgent extends http.Agent {
  public readonly protocol = 'https:';
  private readonly proxy: URL;

  constructor(proxy: URL) {
    super({ keepAlive: false });
    this.proxy = proxy;
  }

  public override createConnection(
    opts: http.ClientRequestArgs & { servername?: string },
    callback?: (err: Error | null, stream: stream.Duplex) => void
  ): stream.Duplex | null | undefined {
    const targetHost = opts.host || opts.hostname || 'localhost';
    const targetPort = Number(opts.port) || 443;
    const proxyHost = this.proxy.hostname;
    const proxyPort =
      Number(this.proxy.port) || (this.proxy.protocol === 'https:' ? 443 : 80);

    const headers: Record<string, string> = {
      Host: `${targetHost}:${targetPort}`,
      'Proxy-Connection': 'Keep-Alive',
    };
    if (this.proxy.username || this.proxy.password) {
      const creds = Buffer.from(
        `${decodeURIComponent(this.proxy.username)}:${decodeURIComponent(
          this.proxy.password
        )}`
      ).toString('base64');
      headers['Proxy-Authorization'] = `Basic ${creds}`;
    }

    const connectReq = new http.ClientRequest({
      protocol: 'http:',
      hostname: proxyHost,
      port: proxyPort,
      method: 'CONNECT',
      path: `${targetHost}:${targetPort}`,
      headers,
      agent: new DirectHttpAgent(),
    });

    let done = false;
    const finish = (err: Error | null, sock?: stream.Duplex): void => {
      if (done) {
        return;
      }
      done = true;
      if (callback) {
        callback(err, sock as stream.Duplex);
      }
    };

    connectReq.on('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        finish(new Error(`代理 CONNECT 失败（HTTP ${res.statusCode}）`));
        return;
      }
      const tlsSocket = tls.connect({
        socket,
        servername: opts.servername || targetHost,
      });
      finish(null, tlsSocket);
    });

    connectReq.on('error', (err) => finish(err));
    connectReq.end();
    return undefined;
  }
}

let cachedWinProxy: { checked: boolean; url: string | null } = {
  checked: false,
  url: null,
};

function detectWindowsSystemProxy(): string | null {
  if (process.platform !== 'win32') {
    return null;
  }
  if (cachedWinProxy.checked) {
    return cachedWinProxy.url;
  }
  cachedWinProxy.checked = true;
  try {
    const out = execFileSync(
      'reg.exe',
      [
        'query',
        'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings',
      ],
      { encoding: 'utf8', timeout: 2000, windowsHide: true }
    );
    const enableMatch = out.match(/ProxyEnable\s+REG_DWORD\s+0x([0-9a-fA-F]+)/);
    const enabled = enableMatch ? Number.parseInt(enableMatch[1], 16) === 1 : false;
    if (!enabled) {
      cachedWinProxy.url = null;
      return null;
    }
    const serverMatch = out.match(/ProxyServer\s+REG_SZ\s+(.+)/);
    if (!serverMatch) {
      cachedWinProxy.url = null;
      return null;
    }
    let raw = serverMatch[1].trim();
    // Handle per-scheme entries like "http=127.0.0.1:7897;https=127.0.0.1:7897"
    if (raw.includes('=')) {
      const entries = raw.split(';');
      const httpsEntry = entries.find((e) => e.toLowerCase().startsWith('https='));
      const httpEntry = entries.find((e) => e.toLowerCase().startsWith('http='));
      raw = (httpsEntry || httpEntry || '').split('=')[1]?.trim() || '';
    }
    if (!raw) {
      cachedWinProxy.url = null;
      return null;
    }
    cachedWinProxy.url = /^https?:\/\//i.test(raw) ? raw : `http://${raw}`;
    return cachedWinProxy.url;
  } catch {
    cachedWinProxy.url = null;
    return null;
  }
}

function isLoopbackHost(hostname: string): boolean {
  return (
    hostname === '127.0.0.1' ||
    hostname === 'localhost' ||
    hostname === '::1' ||
    hostname === '[::1]'
  );
}

function parseProxyUrl(raw: string | undefined): URL | null {
  const s = (raw || '').trim();
  if (!s) {
    return null;
  }
  try {
    return new URL(/^https?:\/\//i.test(s) ? s : `http://${s}`);
  } catch {
    return null;
  }
}

function normalizeHeaders(
  input: FetchHeadersInit | undefined
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!input) {
    return out;
  }
  if (input instanceof Headers) {
    input.forEach((v, k) => {
      out[k] = v;
    });
  } else if (Array.isArray(input)) {
    for (const [k, v] of input) {
      out[k] = v;
    }
  } else {
    for (const [k, v] of Object.entries(input)) {
      if (v !== undefined) {
        out[k] = String(v);
      }
    }
  }
  return out;
}

function decodeBody(buf: Buffer, encoding: string | undefined): Buffer {
  const enc = (encoding || '').toLowerCase().trim();
  if (!buf.length) {
    return buf;
  }
  try {
    if (enc === 'gzip') {
      return zlib.gunzipSync(buf);
    }
    if (enc === 'deflate') {
      return zlib.inflateSync(buf);
    }
    if (enc === 'br') {
      return zlib.brotliDecompressSync(buf);
    }
  } catch {
    // Return raw buffer if decompression fails
  }
  return buf;
}

function singleRequest(
  targetUrl: URL,
  method: string,
  headers: Record<string, string>,
  body: Buffer | undefined,
  proxy: URL | null,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<Response> {
  return new Promise<Response>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('请求已取消'));
      return;
    }

    const isHttps = targetUrl.protocol === 'https:';
    const loopback = isLoopbackHost(targetUrl.hostname);
    const effectiveProxy = loopback ? null : proxy;

    let req: http.ClientRequest;

    const reqHeaders: Record<string, string> = {
      'Accept-Encoding': 'gzip, deflate, br',
      Connection: 'close',
      ...headers,
    };
    if (body !== undefined && !Object.keys(reqHeaders).some((k) => k.toLowerCase() === 'content-length')) {
      reqHeaders['Content-Length'] = String(body.length);
    }

    if (isHttps) {
      const agent = effectiveProxy
        ? new HttpConnectTlsAgent(effectiveProxy)
        : new DirectTlsAgent();
      req = new http.ClientRequest({
        protocol: 'https:',
        hostname: targetUrl.hostname,
        port: Number(targetUrl.port) || 443,
        defaultPort: 443,
        path: `${targetUrl.pathname}${targetUrl.search}`,
        method,
        headers: reqHeaders,
        agent,
      });
    } else if (effectiveProxy) {
      const proxyPort = Number(effectiveProxy.port) || 80;
      const proxyHeaders: Record<string, string> = {
        Host: targetUrl.host,
        ...reqHeaders,
      };
      if (effectiveProxy.username || effectiveProxy.password) {
        const creds = Buffer.from(
          `${decodeURIComponent(effectiveProxy.username)}:${decodeURIComponent(
            effectiveProxy.password
          )}`
        ).toString('base64');
        proxyHeaders['Proxy-Authorization'] = `Basic ${creds}`;
      }
      req = new http.ClientRequest({
        protocol: 'http:',
        hostname: effectiveProxy.hostname,
        port: proxyPort,
        path: targetUrl.toString(),
        method,
        headers: proxyHeaders,
        agent: new DirectHttpAgent(),
      });
    } else {
      req = new http.ClientRequest({
        protocol: 'http:',
        hostname: targetUrl.hostname,
        port: Number(targetUrl.port) || 80,
        defaultPort: 80,
        path: `${targetUrl.pathname}${targetUrl.search}`,
        method,
        headers: reqHeaders,
        agent: new DirectHttpAgent(),
      });
    }

    let settled = false;
    const finishError = (err: Error): void => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      reject(err);
    };

    const timer = setTimeout(() => {
      req.destroy(new Error(`网络请求超时（${Math.round(timeoutMs / 1000)}s）：${targetUrl.origin}${targetUrl.pathname}`));
    }, timeoutMs);

    const onAbort = (): void => {
      req.destroy(new Error('请求已取消'));
    };
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    const cleanup = (): void => {
      clearTimeout(timer);
      if (signal) {
        signal.removeEventListener('abort', onAbort);
      }
    };

    req.on('error', (err) => finishError(err));

    req.on('response', (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer | string) => {
        chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
      });
      res.on('error', (err) => finishError(err));
      res.on('end', () => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();

        const rawBuf = Buffer.concat(chunks);
        const contentEncoding =
          typeof res.headers['content-encoding'] === 'string'
            ? res.headers['content-encoding']
            : undefined;
        const decoded = decodeBody(rawBuf, contentEncoding);

        const respHeaders = new Headers();
        for (const [k, v] of Object.entries(res.headers)) {
          if (v === undefined || k.toLowerCase() === 'content-encoding' || k.toLowerCase() === 'content-length') {
            continue;
          }
          if (Array.isArray(v)) {
            for (const item of v) {
              respHeaders.append(k, item);
            }
          } else {
            respHeaders.set(k, v);
          }
        }

        const status = res.statusCode ?? 200;
        const nullBodyStatus = status === 204 || status === 205 || status === 304;
        resolve(
          new Response(nullBodyStatus ? null : new Uint8Array(decoded), {
            status,
            statusText: res.statusMessage || '',
            headers: respHeaders,
          })
        );
      });
    });

    if (body !== undefined && body.length > 0) {
      req.write(body);
    }
    req.end();
  });
}

/**
 * Creates a resilient Node.js `fetch`-compatible HTTP transport built on
 * `http.ClientRequest` + `tls.connect` that bypasses Electron/VS Code's
 * patched `globalThis.fetch` and supports both direct connections (e.g. Clash
 * TUN) and HTTP CONNECT proxies with automatic Windows system-proxy fallback.
 */
export function createNodeHttpFetch(
  options: NodeHttpFetchOptions = {}
): FetchLike {
  let preferSystemProxy = false;
  const defaultTimeout = options.timeoutMs ?? 15_000;

  return (async (
    input: FetchInput,
    init?: RequestInit
  ): Promise<Response> => {
    const initialUrl =
      typeof input === 'string'
        ? new URL(input)
        : input instanceof URL
        ? input
        : new URL(input.url);

    let currentUrl = initialUrl;
    let method = (init?.method || 'GET').toUpperCase();
    const headers = normalizeHeaders(init?.headers);
    const signal = init?.signal ?? undefined;
    const redirectMode = init?.redirect ?? 'follow';

    let bodyBuf: Buffer | undefined;
    if (init?.body !== undefined && init?.body !== null) {
      if (typeof init.body === 'string') {
        bodyBuf = Buffer.from(init.body, 'utf8');
      } else if (Buffer.isBuffer(init.body)) {
        bodyBuf = init.body;
      } else if (init.body instanceof Uint8Array) {
        bodyBuf = Buffer.from(init.body);
      } else if (init.body instanceof URLSearchParams) {
        bodyBuf = Buffer.from(init.body.toString(), 'utf8');
      } else {
        bodyBuf = Buffer.from(String(init.body), 'utf8');
      }
    }

    const explicitProxy = parseProxyUrl(
      options.proxyUrl ||
        process.env.HTTPS_PROXY ||
        process.env.https_proxy ||
        process.env.HTTP_PROXY ||
        process.env.http_proxy
    );

    const runWithFallback = async (url: URL): Promise<Response> => {
      const t0 = Date.now();
      const loopback = isLoopbackHost(url.hostname);
      const sysProxy = !loopback && !explicitProxy
        ? parseProxyUrl(detectWindowsSystemProxy() ?? undefined)
        : null;

      const primaryProxy = explicitProxy ?? (preferSystemProxy ? sysProxy : null);
      const fallbackProxy =
        !explicitProxy && !loopback
          ? preferSystemProxy
            ? null
            : sysProxy
          : null;

      try {
        const res = await singleRequest(
          url,
          method,
          headers,
          bodyBuf,
          primaryProxy,
          defaultTimeout,
          signal
        );
        options.onLog?.(
          `[HTTP] ${method} ${url.origin}${url.pathname} -> ${res.status} (${
            Date.now() - t0
          }ms${primaryProxy ? `, proxy=${primaryProxy.host}` : ''})`
        );
        return res;
      } catch (err) {
        if (signal?.aborted || !fallbackProxy) {
          options.onLog?.(
            `[HTTP] ${method} ${url.origin}${url.pathname} FAILED (${
              Date.now() - t0
            }ms): ${err instanceof Error ? err.message : String(err)}`
          );
          throw err;
        }
        options.onLog?.(
          `[HTTP] 直连失败，自动回退到系统代理 ${fallbackProxy.host}: ${
            err instanceof Error ? err.message : String(err)
          }`
        );
        const res = await singleRequest(
          url,
          method,
          headers,
          bodyBuf,
          fallbackProxy,
          defaultTimeout,
          signal
        );
        preferSystemProxy = true;
        options.onLog?.(
          `[HTTP] ${method} ${url.origin}${url.pathname} -> ${res.status} (${
            Date.now() - t0
          }ms, proxy=${fallbackProxy.host})`
        );
        return res;
      }
    };

    for (let hops = 0; hops < 5; hops++) {
      const res = await runWithFallback(currentUrl);
      if (
        redirectMode === 'follow' &&
        (res.status === 301 ||
          res.status === 302 ||
          res.status === 303 ||
          res.status === 307 ||
          res.status === 308)
      ) {
        const loc = res.headers.get('location');
        if (loc) {
          currentUrl = new URL(loc, currentUrl);
          if (res.status === 303) {
            method = 'GET';
            bodyBuf = undefined;
          }
          continue;
        }
      }
      return res;
    }

    throw new Error('HTTP 重定向次数过多');
  }) as FetchLike;
}
