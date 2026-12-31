#!/usr/bin/env node
"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// src/core/client.ts
var crypto2 = __toESM(require("node:crypto"));

// src/core/config.ts
var fs = __toESM(require("node:fs"));
var os = __toESM(require("node:os"));
var path = __toESM(require("node:path"));
var DEFAULT_CLIENT_ID = "zbDiShXUYhS-Dj0YqqYuMCQGXOqISRI4DqfqIHGuZLw";
var DEFAULT_CONFIG = {
  baseUrl: "https://sb.sb",
  clientId: DEFAULT_CLIENT_ID,
  clientSecret: "",
  redirectUri: "http://127.0.0.1:17492/callback",
  scopes: "openid profile api:read api:write offline_access",
  topicLayout: "tree",
  hidePinnedTopics: false,
  pageSize: 30,
  notificationPollSeconds: 180,
  browserMode: "external",
  proxyUrl: ""
};
function normalizeBaseUrl(raw) {
  const trimmed = raw.trim();
  if (!trimmed) {
    return DEFAULT_CONFIG.baseUrl;
  }
  return trimmed.replace(/\/+$/, "");
}
function getConfigDir() {
  const envDir = process.env.SBBBS_CONFIG_DIR?.trim();
  if (envDir) {
    return envDir;
  }
  if (process.platform === "win32") {
    const localAppData = process.env.LOCALAPPDATA;
    if (localAppData) {
      return path.join(localAppData, "sbbbs-vscode");
    }
    return path.join(os.homedir(), ".sbbbs-vscode");
  }
  const xdg = process.env.XDG_CONFIG_HOME;
  if (xdg) {
    return path.join(xdg, "sbbbs-vscode");
  }
  return path.join(os.homedir(), ".config", "sbbbs-vscode");
}
function ensureConfigDir(dir = getConfigDir()) {
  fs.mkdirSync(dir, { recursive: true, mode: 448 });
  return dir;
}
function getConfigFilePath(dir = getConfigDir()) {
  return path.join(dir, "config.json");
}
function loadSharedConfig(dir = getConfigDir()) {
  let fileData = {};
  const configPath = getConfigFilePath(dir);
  try {
    if (fs.existsSync(configPath)) {
      const raw = fs.readFileSync(configPath, "utf8");
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        fileData = parsed;
      }
    }
  } catch {
  }
  const merged = {
    ...DEFAULT_CONFIG,
    ...fileData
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
  merged.clientSecret = (merged.clientSecret || "").trim();
  merged.proxyUrl = (merged.proxyUrl || "").trim();
  merged.redirectUri = (merged.redirectUri || DEFAULT_CONFIG.redirectUri).trim();
  merged.scopes = (merged.scopes || DEFAULT_CONFIG.scopes).trim();
  merged.topicLayout = merged.topicLayout === "flat" ? "flat" : "tree";
  merged.hidePinnedTopics = Boolean(merged.hidePinnedTopics);
  merged.pageSize = Math.min(50, Math.max(10, Number(merged.pageSize) || 30));
  merged.notificationPollSeconds = Math.max(
    0,
    Number.isFinite(Number(merged.notificationPollSeconds)) ? Number(merged.notificationPollSeconds) : 180
  );
  merged.browserMode = merged.browserMode === "integrated" ? "integrated" : "external";
  return merged;
}
function saveSharedConfig(patch, dir = getConfigDir()) {
  ensureConfigDir(dir);
  const current = loadSharedConfig(dir);
  const next = {
    ...current,
    ...patch,
    baseUrl: normalizeBaseUrl(patch.baseUrl ?? current.baseUrl)
  };
  const configPath = getConfigFilePath(dir);
  const tmpPath = `${configPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(next, null, 2), {
    encoding: "utf8",
    mode: 384
  });
  fs.renameSync(tmpPath, configPath);
  return next;
}

// src/core/errors.ts
var SbbbsApiError = class extends Error {
  status;
  code;
  description;
  retryAfter;
  remaining;
  postingNoticeUrl;
  reviewUrl;
  raw;
  constructor(status, code, description, extra) {
    super(description || `${code} (HTTP ${status})`);
    this.name = "SbbbsApiError";
    this.status = status;
    this.code = code;
    this.description = description;
    this.retryAfter = extra?.retryAfter;
    this.remaining = extra?.remaining;
    this.postingNoticeUrl = extra?.postingNoticeUrl;
    this.reviewUrl = extra?.reviewUrl;
    this.raw = extra?.raw;
  }
  isUnauthorized() {
    return this.status === 401 || this.code === "unauthorized" || this.code === "invalid_token";
  }
  isPostingNoticeRequired() {
    return this.status === 403 && this.code === "posting_notice_required";
  }
  isPostingNoticeNotStarted() {
    return this.status === 409 && this.code === "posting_notice_not_started";
  }
  isPaidAction() {
    return this.status === 403 && this.code === "paid_action";
  }
  isFirstPostReview() {
    return this.status === 403 && this.code === "first_post_review";
  }
  isTooSoon() {
    return this.status === 429 && this.code === "too_soon";
  }
  isRateLimited() {
    return this.status === 429 && (this.code === "rate_limited" || this.code === "slow_down");
  }
  isMarketBoard() {
    return this.status === 400 && this.code === "market_board";
  }
};
function formatUserError(err) {
  if (err instanceof SbbbsApiError) {
    if (err.isPaidAction()) {
      return `${err.description || "\u8BE5\u64CD\u4F5C\u9700\u8981\u6D88\u8017\u70E7\u997C\uFF0C\u7B2C\u4E09\u65B9\u5E94\u7528\u65E0\u6CD5\u6263\u8D39"}\uFF08\u8BF7\u5728\u6D4F\u89C8\u5668\u4E2D\u5B8C\u6210\uFF09`;
    }
    if (err.isTooSoon()) {
      const wait = err.retryAfter ?? err.remaining;
      const suffix = typeof wait === "number" ? `\uFF0C\u8BF7 ${wait} \u79D2\u540E\u91CD\u8BD5` : "";
      return `${err.description || "\u64CD\u4F5C\u592A\u9891\u7E41"}${suffix}`;
    }
    if (err.isRateLimited()) {
      return `${err.description || "\u89E6\u53D1\u63A5\u53E3\u901F\u7387\u9650\u5236"}\uFF0C\u8BF7\u7A0D\u540E\u518D\u8BD5`;
    }
    if (err.isUnauthorized()) {
      return err.description || "\u767B\u5F55\u5DF2\u5931\u6548\u6216\u672A\u767B\u5F55\uFF0C\u8BF7\u5148\u6267\u884C OIDC \u767B\u5F55";
    }
    if (err.isMarketBoard()) {
      return err.description || "\u4EA4\u6613/\u62FC\u8F66\u7248\u5757\u9700\u5728\u7F51\u9875\u96C6\u5E02\u8868\u5355\u53D1\u5E03\uFF0C\u4E0D\u652F\u6301\u666E\u901A\u63A5\u53E3\u53D1\u8D34";
    }
    return err.description || `${err.code} (HTTP ${err.status})`;
  }
  if (err instanceof Error) {
    return err.message;
  }
  return String(err);
}

// src/core/httpClient.ts
var import_node_child_process = require("node:child_process");
var http = __toESM(require("node:http"));
var net = __toESM(require("node:net"));
var tls = __toESM(require("node:tls"));
var zlib = __toESM(require("node:zlib"));
var DirectTlsAgent = class extends http.Agent {
  protocol = "https:";
  constructor() {
    super({ keepAlive: false });
  }
  createConnection(opts) {
    const host = opts.host || opts.hostname || "localhost";
    const port = Number(opts.port) || 443;
    const rawSocket = net.connect({ host, port, family: 4 });
    return tls.connect({
      socket: rawSocket,
      servername: opts.servername || host
    });
  }
};
var DirectHttpAgent = class extends http.Agent {
  constructor() {
    super({ keepAlive: false });
  }
};
var HttpConnectTlsAgent = class extends http.Agent {
  protocol = "https:";
  proxy;
  constructor(proxy) {
    super({ keepAlive: false });
    this.proxy = proxy;
  }
  createConnection(opts, callback) {
    const targetHost = opts.host || opts.hostname || "localhost";
    const targetPort = Number(opts.port) || 443;
    const proxyHost = this.proxy.hostname;
    const proxyPort = Number(this.proxy.port) || (this.proxy.protocol === "https:" ? 443 : 80);
    const headers = {
      Host: `${targetHost}:${targetPort}`,
      "Proxy-Connection": "Keep-Alive"
    };
    if (this.proxy.username || this.proxy.password) {
      const creds = Buffer.from(
        `${decodeURIComponent(this.proxy.username)}:${decodeURIComponent(
          this.proxy.password
        )}`
      ).toString("base64");
      headers["Proxy-Authorization"] = `Basic ${creds}`;
    }
    const connectReq = new http.ClientRequest({
      protocol: "http:",
      hostname: proxyHost,
      port: proxyPort,
      method: "CONNECT",
      path: `${targetHost}:${targetPort}`,
      headers,
      agent: new DirectHttpAgent()
    });
    let done = false;
    const finish = (err, sock) => {
      if (done) {
        return;
      }
      done = true;
      if (callback) {
        callback(err, sock);
      }
    };
    connectReq.on("connect", (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        finish(new Error(`\u4EE3\u7406 CONNECT \u5931\u8D25\uFF08HTTP ${res.statusCode}\uFF09`));
        return;
      }
      const tlsSocket = tls.connect({
        socket,
        servername: opts.servername || targetHost
      });
      finish(null, tlsSocket);
    });
    connectReq.on("error", (err) => finish(err));
    connectReq.end();
    return void 0;
  }
};
var cachedWinProxy = {
  checked: false,
  url: null
};
function detectWindowsSystemProxy() {
  if (process.platform !== "win32") {
    return null;
  }
  if (cachedWinProxy.checked) {
    return cachedWinProxy.url;
  }
  cachedWinProxy.checked = true;
  try {
    const out = (0, import_node_child_process.execFileSync)(
      "reg.exe",
      [
        "query",
        "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings"
      ],
      { encoding: "utf8", timeout: 2e3, windowsHide: true }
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
    if (raw.includes("=")) {
      const entries = raw.split(";");
      const httpsEntry = entries.find((e) => e.toLowerCase().startsWith("https="));
      const httpEntry = entries.find((e) => e.toLowerCase().startsWith("http="));
      raw = (httpsEntry || httpEntry || "").split("=")[1]?.trim() || "";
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
function isLoopbackHost(hostname) {
  return hostname === "127.0.0.1" || hostname === "localhost" || hostname === "::1" || hostname === "[::1]";
}
function parseProxyUrl(raw) {
  const s = (raw || "").trim();
  if (!s) {
    return null;
  }
  try {
    return new URL(/^https?:\/\//i.test(s) ? s : `http://${s}`);
  } catch {
    return null;
  }
}
function normalizeHeaders(input) {
  const out = {};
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
      if (v !== void 0) {
        out[k] = String(v);
      }
    }
  }
  return out;
}
function decodeBody(buf, encoding) {
  const enc = (encoding || "").toLowerCase().trim();
  if (!buf.length) {
    return buf;
  }
  try {
    if (enc === "gzip") {
      return zlib.gunzipSync(buf);
    }
    if (enc === "deflate") {
      return zlib.inflateSync(buf);
    }
    if (enc === "br") {
      return zlib.brotliDecompressSync(buf);
    }
  } catch {
  }
  return buf;
}
function singleRequest(targetUrl, method, headers, body, proxy, timeoutMs, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("\u8BF7\u6C42\u5DF2\u53D6\u6D88"));
      return;
    }
    const isHttps = targetUrl.protocol === "https:";
    const loopback = isLoopbackHost(targetUrl.hostname);
    const effectiveProxy = loopback ? null : proxy;
    let req;
    const reqHeaders = {
      "Accept-Encoding": "gzip, deflate, br",
      Connection: "close",
      ...headers
    };
    if (body !== void 0 && !Object.keys(reqHeaders).some((k) => k.toLowerCase() === "content-length")) {
      reqHeaders["Content-Length"] = String(body.length);
    }
    if (isHttps) {
      const agent = effectiveProxy ? new HttpConnectTlsAgent(effectiveProxy) : new DirectTlsAgent();
      req = new http.ClientRequest({
        protocol: "https:",
        hostname: targetUrl.hostname,
        port: Number(targetUrl.port) || 443,
        defaultPort: 443,
        path: `${targetUrl.pathname}${targetUrl.search}`,
        method,
        headers: reqHeaders,
        agent
      });
    } else if (effectiveProxy) {
      const proxyPort = Number(effectiveProxy.port) || 80;
      const proxyHeaders = {
        Host: targetUrl.host,
        ...reqHeaders
      };
      if (effectiveProxy.username || effectiveProxy.password) {
        const creds = Buffer.from(
          `${decodeURIComponent(effectiveProxy.username)}:${decodeURIComponent(
            effectiveProxy.password
          )}`
        ).toString("base64");
        proxyHeaders["Proxy-Authorization"] = `Basic ${creds}`;
      }
      req = new http.ClientRequest({
        protocol: "http:",
        hostname: effectiveProxy.hostname,
        port: proxyPort,
        path: targetUrl.toString(),
        method,
        headers: proxyHeaders,
        agent: new DirectHttpAgent()
      });
    } else {
      req = new http.ClientRequest({
        protocol: "http:",
        hostname: targetUrl.hostname,
        port: Number(targetUrl.port) || 80,
        defaultPort: 80,
        path: `${targetUrl.pathname}${targetUrl.search}`,
        method,
        headers: reqHeaders,
        agent: new DirectHttpAgent()
      });
    }
    let settled = false;
    const finishError = (err) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      reject(err);
    };
    const timer = setTimeout(() => {
      req.destroy(new Error(`\u7F51\u7EDC\u8BF7\u6C42\u8D85\u65F6\uFF08${Math.round(timeoutMs / 1e3)}s\uFF09\uFF1A${targetUrl.origin}${targetUrl.pathname}`));
    }, timeoutMs);
    const onAbort = () => {
      req.destroy(new Error("\u8BF7\u6C42\u5DF2\u53D6\u6D88"));
    };
    if (signal) {
      signal.addEventListener("abort", onAbort, { once: true });
    }
    const cleanup = () => {
      clearTimeout(timer);
      if (signal) {
        signal.removeEventListener("abort", onAbort);
      }
    };
    req.on("error", (err) => finishError(err));
    req.on("response", (res) => {
      const chunks = [];
      res.on("data", (chunk) => {
        chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
      });
      res.on("error", (err) => finishError(err));
      res.on("end", () => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        const rawBuf = Buffer.concat(chunks);
        const contentEncoding = typeof res.headers["content-encoding"] === "string" ? res.headers["content-encoding"] : void 0;
        const decoded = decodeBody(rawBuf, contentEncoding);
        const respHeaders = new Headers();
        for (const [k, v] of Object.entries(res.headers)) {
          if (v === void 0 || k.toLowerCase() === "content-encoding" || k.toLowerCase() === "content-length") {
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
            statusText: res.statusMessage || "",
            headers: respHeaders
          })
        );
      });
    });
    if (body !== void 0 && body.length > 0) {
      req.write(body);
    }
    req.end();
  });
}
function createNodeHttpFetch(options = {}) {
  let preferSystemProxy = false;
  const defaultTimeout = options.timeoutMs ?? 15e3;
  return (async (input, init) => {
    const initialUrl = typeof input === "string" ? new URL(input) : input instanceof URL ? input : new URL(input.url);
    let currentUrl = initialUrl;
    let method = (init?.method || "GET").toUpperCase();
    const headers = normalizeHeaders(init?.headers);
    const signal = init?.signal ?? void 0;
    const redirectMode = init?.redirect ?? "follow";
    let bodyBuf;
    if (init?.body !== void 0 && init?.body !== null) {
      if (typeof init.body === "string") {
        bodyBuf = Buffer.from(init.body, "utf8");
      } else if (Buffer.isBuffer(init.body)) {
        bodyBuf = init.body;
      } else if (init.body instanceof Uint8Array) {
        bodyBuf = Buffer.from(init.body);
      } else if (init.body instanceof URLSearchParams) {
        bodyBuf = Buffer.from(init.body.toString(), "utf8");
      } else {
        bodyBuf = Buffer.from(String(init.body), "utf8");
      }
    }
    const explicitProxy = parseProxyUrl(
      options.proxyUrl || process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy
    );
    const runWithFallback = async (url) => {
      const t0 = Date.now();
      const loopback = isLoopbackHost(url.hostname);
      const sysProxy = !loopback && !explicitProxy ? parseProxyUrl(detectWindowsSystemProxy() ?? void 0) : null;
      const primaryProxy = explicitProxy ?? (preferSystemProxy ? sysProxy : null);
      const fallbackProxy = !explicitProxy && !loopback ? preferSystemProxy ? null : sysProxy : null;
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
          `[HTTP] ${method} ${url.origin}${url.pathname} -> ${res.status} (${Date.now() - t0}ms${primaryProxy ? `, proxy=${primaryProxy.host}` : ""})`
        );
        return res;
      } catch (err) {
        if (signal?.aborted || !fallbackProxy) {
          options.onLog?.(
            `[HTTP] ${method} ${url.origin}${url.pathname} FAILED (${Date.now() - t0}ms): ${err instanceof Error ? err.message : String(err)}`
          );
          throw err;
        }
        options.onLog?.(
          `[HTTP] \u76F4\u8FDE\u5931\u8D25\uFF0C\u81EA\u52A8\u56DE\u9000\u5230\u7CFB\u7EDF\u4EE3\u7406 ${fallbackProxy.host}: ${err instanceof Error ? err.message : String(err)}`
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
          `[HTTP] ${method} ${url.origin}${url.pathname} -> ${res.status} (${Date.now() - t0}ms, proxy=${fallbackProxy.host})`
        );
        return res;
      }
    };
    for (let hops = 0; hops < 5; hops++) {
      const res = await runWithFallback(currentUrl);
      if (redirectMode === "follow" && (res.status === 301 || res.status === 302 || res.status === 303 || res.status === 307 || res.status === 308)) {
        const loc = res.headers.get("location");
        if (loc) {
          currentUrl = new URL(loc, currentUrl);
          if (res.status === 303) {
            method = "GET";
            bodyBuf = void 0;
          }
          continue;
        }
      }
      return res;
    }
    throw new Error("HTTP \u91CD\u5B9A\u5411\u6B21\u6570\u8FC7\u591A");
  });
}

// src/core/oidc.ts
var import_node_child_process2 = require("node:child_process");
var crypto = __toESM(require("node:crypto"));
var http2 = __toESM(require("node:http"));
var discoveryCache = /* @__PURE__ */ new Map();
var DISCOVERY_TTL_MS = 10 * 60 * 1e3;
var HTTP_TIMEOUT_MS = 2e4;
function createTimeoutSignal(parent, ms = HTTP_TIMEOUT_MS) {
  const timeout = AbortSignal.timeout(ms);
  return parent ? AbortSignal.any([parent, timeout]) : timeout;
}
function base64UrlEncode(buf) {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function generatePkcePair() {
  const verifier = base64UrlEncode(crypto.randomBytes(32));
  const challenge = base64UrlEncode(
    crypto.createHash("sha256").update(verifier, "ascii").digest()
  );
  const state = base64UrlEncode(crypto.randomBytes(24));
  return { verifier, challenge, state };
}
async function discoverOidc(baseUrl, fetchFn = fetch, options) {
  const normalized = normalizeBaseUrl(baseUrl);
  const cached = discoveryCache.get(normalized);
  if (cached && Date.now() - cached.at < DISCOVERY_TTL_MS) {
    return cached.doc;
  }
  const url = `${normalized}/.well-known/openid-configuration`;
  try {
    const res = await fetchFn(url, {
      headers: { Accept: "application/json" },
      signal: createTimeoutSignal(options?.signal, 12e3)
    });
    if (!res.ok) {
      throw new SbbbsApiError(
        res.status,
        "oidc_discovery_failed",
        `\u83B7\u53D6 OIDC \u53D1\u73B0\u6587\u6863\u5931\u8D25\uFF08HTTP ${res.status}\uFF09`
      );
    }
    const doc = await res.json();
    if (!doc.authorization_endpoint || !doc.token_endpoint) {
      throw new SbbbsApiError(
        500,
        "oidc_discovery_invalid",
        "OIDC \u53D1\u73B0\u6587\u6863\u7F3A\u5C11 authorization_endpoint \u6216 token_endpoint"
      );
    }
    discoveryCache.set(normalized, { doc, at: Date.now() });
    return doc;
  } catch (err) {
    if (options?.signal?.aborted) {
      throw new Error("\u5DF2\u53D6\u6D88 OIDC \u767B\u5F55");
    }
    if (normalized === "https://sb.sb") {
      options?.onLog?.(
        `\u83B7\u53D6 OIDC \u53D1\u73B0\u6587\u6863\u5931\u8D25\uFF0C\u56DE\u9000\u81F3 sb.sb \u5B98\u65B9\u9ED8\u8BA4\u7AEF\u70B9: ${err instanceof Error ? err.message : String(err)}`
      );
      const fallbackDoc = {
        issuer: "https://sb.sb/oidc",
        authorization_endpoint: "https://sb.sb/oidc/authorize",
        token_endpoint: "https://sb.sb/oidc/token",
        userinfo_endpoint: "https://sb.sb/oidc/userinfo",
        revocation_endpoint: "https://sb.sb/oidc/revoke",
        end_session_endpoint: "https://sb.sb/oidc/logout",
        jwks_uri: "https://sb.sb/oidc/keys"
      };
      return fallbackDoc;
    }
    throw err;
  }
}
function buildAuthorizationUrl(discovery, params) {
  const queryParts = [
    ["response_type", "code"],
    ["client_id", params.clientId],
    ["redirect_uri", params.redirectUri],
    ["scope", params.scopes],
    ["state", params.state],
    ["code_challenge", params.codeChallenge],
    ["code_challenge_method", "S256"]
  ];
  const encodedQuery = queryParts.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
  const sep = discovery.authorization_endpoint.includes("?") ? "&" : "?";
  return `${discovery.authorization_endpoint}${sep}${encodedQuery}`;
}
function escapeHtml(input) {
  return input.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function renderCallbackPage(ok, title, detail) {
  const accent = ok ? "#2b6cb0" : "#c53030";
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
async function startLoopbackCallbackServer(redirectUri, expectedState, authUrl, timeoutMs = 18e4, signal, callbacks) {
  let parsed;
  try {
    parsed = new URL(redirectUri);
  } catch {
    throw new Error(`\u65E0\u6548\u7684\u56DE\u8C03\u5730\u5740 redirectUri\uFF1A${redirectUri}`);
  }
  if (parsed.protocol !== "http:" || parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost") {
    throw new Error(
      `\u672C\u673A OIDC \u767B\u5F55\u8981\u6C42\u56DE\u73AF\u56DE\u8C03\u5730\u5740\uFF08http://127.0.0.1:<\u7AEF\u53E3>/... \u6216 http://localhost:<\u7AEF\u53E3>/...\uFF09\uFF0C\u5F53\u524D\u4E3A\uFF1A${redirectUri}`
    );
  }
  const port = Number(parsed.port || 80);
  const expectedPath = (parsed.pathname || "/").replace(/\/+$/, "") || "/";
  const startPath = expectedPath === "/start" ? "/oidc-start" : "/start";
  const startUrl = `http://${parsed.hostname}:${port}${startPath}`;
  let resolveCode;
  let rejectCode;
  const codePromise = new Promise((resolve, reject) => {
    resolveCode = resolve;
    rejectCode = reject;
  });
  let settled = false;
  let timer;
  const server = http2.createServer((req, res) => {
    const reqUrl = new URL(req.url || "/", `http://${parsed.host}`);
    const reqPath = reqUrl.pathname.replace(/\/+$/, "") || "/";
    callbacks?.onLog?.(`\u56DE\u8C03\u670D\u52A1\u6536\u5230\u8BF7\u6C42: ${req.method} ${reqUrl.pathname}`);
    if (reqPath === startPath) {
      callbacks?.onBrowserStarted?.();
      res.writeHead(302, {
        Location: authUrl,
        "Cache-Control": "no-store",
        Connection: "close"
      });
      res.end();
      return;
    }
    if (reqPath !== expectedPath) {
      res.writeHead(404, {
        "Content-Type": "text/plain; charset=utf-8",
        Connection: "close"
      });
      res.end("Not Found");
      return;
    }
    const errCode = reqUrl.searchParams.get("error");
    const errDesc = reqUrl.searchParams.get("error_description");
    const state = reqUrl.searchParams.get("state");
    const code = reqUrl.searchParams.get("code");
    if (errCode) {
      const msg = errDesc || `\u6388\u6743\u88AB\u62D2\u7EDD\uFF08${errCode}\uFF09`;
      res.writeHead(400, {
        "Content-Type": "text/html; charset=utf-8",
        Connection: "close"
      });
      res.end(renderCallbackPage(false, "\u70E7\u997C\u8BBA\u575B\u6388\u6743\u5931\u8D25", msg));
      if (!settled) {
        settled = true;
        cleanup();
        rejectCode(new SbbbsApiError(400, errCode, msg));
      }
      return;
    }
    if (!state || state !== expectedState) {
      const msg = "\u56DE\u8C03 state \u6821\u9A8C\u5931\u8D25\uFF0C\u53EF\u80FD\u5DF2\u88AB\u7BE1\u6539\u6216\u5DF2\u8FC7\u671F\uFF0C\u8BF7\u91CD\u8BD5\u767B\u5F55\u3002";
      res.writeHead(400, {
        "Content-Type": "text/html; charset=utf-8",
        Connection: "close"
      });
      res.end(renderCallbackPage(false, "\u72B6\u6001\u6821\u9A8C\u5931\u8D25", msg));
      if (!settled) {
        settled = true;
        cleanup();
        rejectCode(new Error(msg));
      }
      return;
    }
    if (!code) {
      const msg = "\u56DE\u8C03\u7F3A\u5C11\u6388\u6743\u7801 code\u3002";
      res.writeHead(400, {
        "Content-Type": "text/html; charset=utf-8",
        Connection: "close"
      });
      res.end(renderCallbackPage(false, "\u7F3A\u5C11\u6388\u6743\u7801", msg));
      if (!settled) {
        settled = true;
        cleanup();
        rejectCode(new Error(msg));
      }
      return;
    }
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      Connection: "close"
    });
    res.end(
      renderCallbackPage(
        true,
        "\u70E7\u997C\u8BBA\u575B\u767B\u5F55\u6210\u529F",
        "\u6388\u6743\u5DF2\u5B8C\u6210\uFF0C\u73B0\u5728\u53EF\u4EE5\u5173\u95ED\u6B64\u6807\u7B7E\u9875\u5E76\u8FD4\u56DE VS Code \u6216\u7EC8\u7AEF\u7EE7\u7EED\u4F7F\u7528\u3002"
      )
    );
    if (!settled) {
      settled = true;
      cleanup();
      resolveCode(code);
    }
  });
  const onAbort = () => {
    if (!settled) {
      settled = true;
      cleanup();
      rejectCode(new Error("\u5DF2\u53D6\u6D88 OIDC \u767B\u5F55"));
    }
  };
  const cleanup = () => {
    if (timer) {
      clearTimeout(timer);
      timer = void 0;
    }
    if (signal) {
      signal.removeEventListener("abort", onAbort);
    }
    try {
      server.close();
      server.closeAllConnections?.();
    } catch {
    }
  };
  if (signal) {
    if (signal.aborted) {
      throw new Error("\u5DF2\u53D6\u6D88 OIDC \u767B\u5F55");
    }
    signal.addEventListener("abort", onAbort, { once: true });
  }
  await new Promise((resolve, reject) => {
    server.once("error", (err) => {
      cleanup();
      const e = err;
      if (e.code === "EADDRINUSE") {
        reject(
          new Error(
            `\u672C\u5730\u56DE\u8C03\u7AEF\u53E3 ${port} \u5DF2\u88AB\u5360\u7528\uFF0C\u8BF7\u5173\u95ED\u5360\u7528\u8FDB\u7A0B\u6216\u4FEE\u6539 sbbbs.oidc.redirectUri \u7AEF\u53E3\u540E\u91CD\u8BD5\u3002`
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
      rejectCode(new Error("\u7B49\u5F85\u6D4F\u89C8\u5668\u5B8C\u6210 OIDC \u6388\u6743\u8D85\u65F6\uFF0C\u8BF7\u91CD\u65B0\u53D1\u8D77\u767B\u5F55\u3002"));
    }
  }, timeoutMs);
  return {
    startUrl,
    waitForCode: () => codePromise,
    close: () => {
      if (!settled) {
        settled = true;
        cleanup();
        rejectCode(new Error("\u767B\u5F55\u56DE\u8C03\u670D\u52A1\u5DF2\u5173\u95ED"));
      }
    }
  };
}
async function postFormEndpoint(endpoint, form, fetchFn) {
  const body = new URLSearchParams(form);
  const res = await fetchFn(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json"
    },
    body: body.toString(),
    signal: createTimeoutSignal()
  });
  const text = await res.text();
  let json = {};
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
    }
  }
  if (!res.ok) {
    const code = typeof json.error === "string" ? json.error : `http_${res.status}`;
    const desc = typeof json.error_description === "string" ? json.error_description : text || `OIDC \u8BF7\u6C42\u5931\u8D25\uFF08HTTP ${res.status}\uFF09`;
    throw new SbbbsApiError(res.status, code, desc, { raw: json });
  }
  return json;
}
async function exchangeAuthorizationCode(discovery, params, fetchFn = fetch) {
  const form = {
    grant_type: "authorization_code",
    code: params.code,
    redirect_uri: params.redirectUri,
    client_id: params.clientId,
    code_verifier: params.codeVerifier
  };
  if (params.clientSecret) {
    form.client_secret = params.clientSecret;
  }
  return postFormEndpoint(
    discovery.token_endpoint,
    form,
    fetchFn
  );
}
async function refreshOidcToken(discovery, params, fetchFn = fetch) {
  const form = {
    grant_type: "refresh_token",
    refresh_token: params.refreshToken,
    client_id: params.clientId
  };
  if (params.clientSecret) {
    form.client_secret = params.clientSecret;
  }
  return postFormEndpoint(
    discovery.token_endpoint,
    form,
    fetchFn
  );
}
async function revokeOidcToken(discovery, params, fetchFn = fetch) {
  if (!discovery.revocation_endpoint) {
    return;
  }
  const form = {
    token: params.token,
    client_id: params.clientId
  };
  if (params.tokenTypeHint) {
    form.token_type_hint = params.tokenTypeHint;
  }
  if (params.clientSecret) {
    form.client_secret = params.clientSecret;
  }
  try {
    await postFormEndpoint(
      discovery.revocation_endpoint,
      form,
      fetchFn
    );
  } catch {
  }
}
async function fetchOidcUserInfo(discovery, accessToken, fetchFn = fetch) {
  if (!discovery.userinfo_endpoint) {
    return null;
  }
  const res = await fetchFn(discovery.userinfo_endpoint, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json"
    },
    signal: createTimeoutSignal()
  });
  if (!res.ok) {
    return null;
  }
  return await res.json();
}
async function performOidcLogin(config, store, openBrowser, options) {
  if (!config.clientId) {
    throw new Error(
      "\u5C1A\u672A\u914D\u7F6E OIDC client_id\u3002\u8BF7\u5148\u5728\u8BBA\u575B\u300C\u4E2A\u4EBA\u8BBE\u7F6E \u2192 \u5F00\u53D1\u8005\u5E94\u7528\u300D\u521B\u5EFA\u516C\u5F00\u5BA2\u6237\u7AEF\uFF08\u52FE\u9009 api:read / api:write\uFF0C\u56DE\u8C03\u586B " + config.redirectUri + "\uFF09\uFF0C\u518D\u914D\u7F6E sbbbs.oidc.clientId\u3002"
    );
  }
  const fetchFn = options?.fetchFn ?? fetch;
  const log = options?.onLog;
  const progress = options?.onProgress;
  progress?.("\u6B63\u5728\u83B7\u53D6\u8BBA\u575B OIDC \u53D1\u73B0\u6587\u6863\u2026");
  log?.(`\u8BF7\u6C42 OIDC \u53D1\u73B0\u6587\u6863: ${config.baseUrl}/.well-known/openid-configuration`);
  const discovery = await discoverOidc(config.baseUrl, fetchFn, {
    signal: options?.signal,
    onLog: log
  });
  const pkce = generatePkcePair();
  const authUrl = buildAuthorizationUrl(discovery, {
    clientId: config.clientId,
    redirectUri: config.redirectUri,
    scopes: config.scopes,
    state: pkce.state,
    codeChallenge: pkce.challenge
  });
  progress?.(`\u6B63\u5728\u542F\u52A8\u672C\u5730\u56DE\u8C03\u670D\u52A1 (${config.redirectUri})\u2026`);
  const handle = await startLoopbackCallbackServer(
    config.redirectUri,
    pkce.state,
    authUrl,
    options?.timeoutMs ?? 18e4,
    options?.signal,
    {
      onBrowserStarted: () => {
        progress?.("\u6D4F\u89C8\u5668\u5DF2\u6253\u5F00\u70E7\u997C\u8BBA\u575B\u6388\u6743\u9875\uFF0C\u8BF7\u70B9\u51FB\u300C\u540C\u610F\u6388\u6743\u300D\u2026");
      },
      onLog: log
    }
  );
  log?.(`\u672C\u5730\u56DE\u8C03\u670D\u52A1\u5DF2\u542F\u52A8\uFF0C\u5165\u53E3\u5730\u5740: ${handle.startUrl}`);
  log?.(`\u76EE\u6807\u6388\u6743\u5730\u5740: ${authUrl}`);
  try {
    progress?.("\u6B63\u5728\u6253\u5F00\u6D4F\u89C8\u5668\u8FDB\u884C OIDC \u6388\u6743\u2026");
    await openBrowser(handle.startUrl);
    const code = await handle.waitForCode();
    progress?.("\u5DF2\u6536\u5230\u6388\u6743\u56DE\u8C03\uFF0C\u6B63\u5728\u6362\u53D6\u8BBF\u95EE\u4EE4\u724C\u2026");
    log?.("\u6536\u5230\u6388\u6743\u7801 code\uFF0C\u5F00\u59CB\u8BF7\u6C42 token_endpoint");
    const tokenRes = await exchangeAuthorizationCode(
      discovery,
      {
        code,
        redirectUri: config.redirectUri,
        clientId: config.clientId,
        clientSecret: config.clientSecret || void 0,
        codeVerifier: pkce.verifier
      },
      fetchFn
    );
    const now = Date.now();
    const expiresInSec = tokenRes.expires_in ?? 900;
    progress?.("\u6B63\u5728\u83B7\u53D6\u8D26\u53F7\u8D44\u6599\u2026");
    const userInfo = await fetchOidcUserInfo(
      discovery,
      tokenRes.access_token,
      fetchFn
    ).catch(() => null);
    const session = {
      baseUrl: normalizeBaseUrl(config.baseUrl),
      clientId: config.clientId,
      accessToken: tokenRes.access_token,
      refreshToken: tokenRes.refresh_token,
      idToken: tokenRes.id_token,
      scope: tokenRes.scope ?? config.scopes,
      expiresAt: now + expiresInSec * 1e3,
      updatedAt: now,
      user: userInfo ? {
        sub: userInfo.sub,
        username: userInfo.preferred_username || userInfo.name || userInfo.sub
      } : void 0
    };
    await store.save(session);
    log?.(`OIDC \u767B\u5F55\u6210\u529F: user=${session.user?.username ?? "(unknown)"}, scope=${session.scope}`);
    return session;
  } catch (err) {
    handle.close();
    throw err;
  }
}
function openSystemBrowser(url) {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return Promise.reject(new Error(`\u62D2\u7EDD\u6253\u5F00\u975E HTTP(S) \u94FE\u63A5\uFF1A${url}`));
  }
  return new Promise((resolve, reject) => {
    if (process.platform === "win32") {
      (0, import_node_child_process2.execFile)(
        "rundll32.exe",
        ["url.dll,FileProtocolHandler", parsed.toString()],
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
    const cmd = process.platform === "darwin" ? "open" : "xdg-open";
    (0, import_node_child_process2.execFile)(cmd, [parsed.toString()], (err) => {
      if (err) {
        reject(err);
      } else {
        resolve();
      }
    });
  });
}

// src/core/sessionStore.ts
var fs2 = __toESM(require("node:fs"));
var path2 = __toESM(require("node:path"));
var STALE_LOCK_MS = 3e4;
var LOCK_RETRY_MS = 40;
var LOCK_TIMEOUT_MS = 15e3;
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
var FileSessionStore = class {
  dir;
  sessionPath;
  lockPath;
  inProcessChain = Promise.resolve();
  constructor(dir = getConfigDir()) {
    this.dir = dir;
    this.sessionPath = path2.join(dir, "session.json");
    this.lockPath = path2.join(dir, "session.lock");
  }
  getPath() {
    return this.sessionPath;
  }
  async load() {
    try {
      if (!fs2.existsSync(this.sessionPath)) {
        return null;
      }
      const raw = fs2.readFileSync(this.sessionPath, "utf8");
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || typeof parsed.accessToken !== "string" || !parsed.accessToken) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }
  async save(session) {
    ensureConfigDir(this.dir);
    const tmpPath = `${this.sessionPath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
    fs2.writeFileSync(tmpPath, JSON.stringify(session, null, 2), {
      encoding: "utf8",
      mode: 384
    });
    try {
      fs2.renameSync(tmpPath, this.sessionPath);
    } catch {
      fs2.copyFileSync(tmpPath, this.sessionPath);
      try {
        fs2.unlinkSync(tmpPath);
      } catch {
      }
    }
  }
  async clear() {
    try {
      if (fs2.existsSync(this.sessionPath)) {
        fs2.unlinkSync(this.sessionPath);
      }
    } catch {
    }
  }
  async withRefreshLock(fn) {
    const run = async () => {
      ensureConfigDir(this.dir);
      const release = await this.acquireCrossProcessLock();
      try {
        const latest = await this.load();
        return await fn(latest);
      } finally {
        release();
      }
    };
    const next = this.inProcessChain.then(run, run);
    this.inProcessChain = next.then(
      () => void 0,
      () => void 0
    );
    return next;
  }
  async acquireCrossProcessLock() {
    const deadline = Date.now() + LOCK_TIMEOUT_MS;
    while (true) {
      try {
        const fd = fs2.openSync(this.lockPath, "wx", 384);
        try {
          fs2.writeFileSync(
            fd,
            JSON.stringify({ pid: process.pid, at: Date.now() }),
            "utf8"
          );
        } finally {
          fs2.closeSync(fd);
        }
        return () => {
          try {
            fs2.unlinkSync(this.lockPath);
          } catch {
          }
        };
      } catch (err) {
        const code = err.code;
        if (code !== "EEXIST") {
          throw err;
        }
        try {
          const stat = fs2.statSync(this.lockPath);
          if (Date.now() - stat.mtimeMs > STALE_LOCK_MS) {
            fs2.unlinkSync(this.lockPath);
            continue;
          }
        } catch {
          continue;
        }
        if (Date.now() >= deadline) {
          throw new Error("\u83B7\u53D6\u4F1A\u8BDD\u5237\u65B0\u9501\u8D85\u65F6\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5");
        }
        await sleep(LOCK_RETRY_MS);
      }
    }
  }
};

// src/core/client.ts
var REFRESH_SKEW_MS = 6e4;
function generateIdempotencyKey() {
  return `sbbbs-${crypto2.randomUUID()}`;
}
var SbbbsClient = class {
  config;
  store;
  customFetchFn;
  fetchFn;
  siteCache = null;
  siteCacheAt = 0;
  onSessionChange;
  onLog;
  constructor(config, options) {
    this.config = { ...config, baseUrl: normalizeBaseUrl(config.baseUrl) };
    this.store = options?.store ?? new FileSessionStore();
    this.customFetchFn = options?.fetchFn;
    this.onLog = options?.onLog;
    this.fetchFn = options?.fetchFn ?? createNodeHttpFetch({
      proxyUrl: this.config.proxyUrl || void 0,
      onLog: this.onLog
    });
    this.onSessionChange = options?.onSessionChange;
  }
  getConfig() {
    return this.config;
  }
  updateConfig(next) {
    const normalized = normalizeBaseUrl(next.baseUrl);
    if (normalized !== this.config.baseUrl) {
      this.siteCache = null;
      this.siteCacheAt = 0;
    }
    const proxyChanged = (next.proxyUrl || "") !== (this.config.proxyUrl || "");
    this.config = { ...next, baseUrl: normalized };
    if (proxyChanged && !this.customFetchFn) {
      this.fetchFn = createNodeHttpFetch({
        proxyUrl: this.config.proxyUrl || void 0,
        onLog: this.onLog
      });
    }
  }
  getBaseUrl() {
    return this.config.baseUrl;
  }
  resolveWebUrl(relativeOrAbsolute) {
    if (!relativeOrAbsolute) {
      return this.config.baseUrl;
    }
    if (/^https?:\/\//i.test(relativeOrAbsolute)) {
      return relativeOrAbsolute;
    }
    const base = this.siteCache?.base_url ? normalizeBaseUrl(this.siteCache.base_url) : this.config.baseUrl;
    if (relativeOrAbsolute.startsWith("/")) {
      return `${base}${relativeOrAbsolute}`;
    }
    return `${base}/${relativeOrAbsolute}`;
  }
  async getSession() {
    const session = await this.store.load();
    if (!session) {
      return null;
    }
    if (normalizeBaseUrl(session.baseUrl) !== this.config.baseUrl) {
      return null;
    }
    return session;
  }
  async isSignedIn() {
    return await this.getSession() !== null;
  }
  async login(openBrowser, options) {
    const session = await performOidcLogin(
      this.config,
      this.store,
      openBrowser,
      {
        fetchFn: this.fetchFn,
        signal: options?.signal,
        onProgress: options?.onProgress,
        onLog: options?.onLog
      }
    );
    try {
      const me = await this.getMe();
      session.user = {
        sub: session.user?.sub,
        uid: me.uid,
        username: me.username,
        level: me.level,
        levelName: me.level_name
      };
      session.updatedAt = Date.now();
      await this.store.save(session);
    } catch {
    }
    this.siteCache = null;
    this.onSessionChange?.(session);
    return session;
  }
  async logout() {
    const session = await this.store.load();
    if (session?.refreshToken) {
      try {
        const discovery = await discoverOidc(this.config.baseUrl, this.fetchFn);
        await revokeOidcToken(
          discovery,
          {
            token: session.refreshToken,
            tokenTypeHint: "refresh_token",
            clientId: session.clientId || this.config.clientId,
            clientSecret: this.config.clientSecret || void 0
          },
          this.fetchFn
        );
      } catch {
      }
    }
    await this.store.clear();
    this.siteCache = null;
    this.onSessionChange?.(null);
  }
  async getSite(forceRefresh = false) {
    if (!forceRefresh && this.siteCache && Date.now() - this.siteCacheAt < 5 * 60 * 1e3) {
      return this.siteCache;
    }
    const site = await this.request("GET", "/api/v1/site/", {
      authMode: "optional"
    });
    this.siteCache = site;
    this.siteCacheAt = Date.now();
    return site;
  }
  async getMe() {
    return this.request("GET", "/api/v1/me/", {
      authMode: "required"
    });
  }
  async listTopics(opts = {}) {
    const query = {
      forum: opts.forum || void 0,
      sort: opts.sort || void 0,
      kind: opts.kind || void 0,
      cursor: opts.cursor || void 0,
      limit: opts.limit ?? this.config.pageSize
    };
    return this.request("GET", "/api/v1/topics/", {
      query,
      authMode: "optional"
    });
  }
  async getTopic(topicId, opts = {}) {
    const query = {
      layout: opts.layout ?? this.config.topicLayout,
      order: opts.order,
      cursor: opts.cursor || void 0,
      limit: opts.limit,
      reply_id: opts.replyId,
      reply: opts.replyNo
    };
    return this.request(
      "GET",
      `/api/v1/topics/${topicId}/`,
      {
        query,
        authMode: "optional"
      }
    );
  }
  async getFloorReplies(topicId, floorNo, opts = {}) {
    return this.request(
      "GET",
      `/api/v1/topics/${topicId}/floors/${floorNo}/`,
      {
        query: {
          cursor: opts.cursor || void 0,
          limit: opts.limit
        },
        authMode: "optional"
      }
    );
  }
  async createTopic(params) {
    return this.request("POST", "/api/v1/topics/", {
      body: {
        forum: params.forum,
        title: params.title,
        body: params.body
      },
      idempotencyKey: params.idempotencyKey ?? generateIdempotencyKey(),
      authMode: "required"
    });
  }
  async createReply(topicId, body, idempotencyKey) {
    return this.request(
      "POST",
      `/api/v1/topics/${topicId}/replies/`,
      {
        body: { body },
        idempotencyKey: idempotencyKey ?? generateIdempotencyKey(),
        authMode: "required"
      }
    );
  }
  async getPostingNotice() {
    return this.request(
      "GET",
      "/api/v1/me/posting-notice/",
      { authMode: "required" }
    );
  }
  async startPostingNotice() {
    return this.request(
      "POST",
      "/api/v1/me/posting-notice/start/",
      { body: {}, authMode: "required" }
    );
  }
  async acknowledgePostingNotice() {
    return this.request(
      "POST",
      "/api/v1/me/posting-notice/acknowledge/",
      { body: {}, authMode: "required" }
    );
  }
  async listNotifications(opts = {}) {
    const kinds = opts.kinds && opts.kinds.length > 0 ? opts.kinds.join(",") : void 0;
    return this.request(
      "GET",
      "/api/v1/notifications/",
      {
        query: {
          kinds,
          cursor: opts.cursor || void 0,
          limit: opts.limit
        },
        authMode: "required"
      }
    );
  }
  async markAllNotificationsRead() {
    return this.request(
      "POST",
      "/api/v1/notifications/read/",
      {
        body: {},
        authMode: "required"
      }
    );
  }
  async fetchBinary(rawUrl) {
    const url = this.resolveWebUrl(rawUrl);
    const res = await this.fetchFn(url, {
      method: "GET",
      headers: {
        Accept: "image/*,*/*;q=0.8",
        Referer: `${this.getBaseUrl()}/`,
        "User-Agent": "sbbbs-vscode/1.0.0"
      },
      signal: AbortSignal.timeout(2e4)
    });
    if (!res.ok) {
      throw new SbbbsApiError(
        res.status,
        `http_${res.status}`,
        `\u4E0B\u8F7D\u8D44\u6E90\u5931\u8D25\uFF08HTTP ${res.status}\uFF09`
      );
    }
    const buf = new Uint8Array(await res.arrayBuffer());
    return {
      data: buf,
      contentType: res.headers.get("content-type") || ""
    };
  }
  async ensureAccessToken(authMode) {
    const session = await this.getSession();
    if (!session) {
      if (authMode === "required") {
        throw new SbbbsApiError(
          401,
          "unauthorized",
          "\u6B64\u64CD\u4F5C\u9700\u8981\u767B\u5F55\uFF0C\u8BF7\u5148\u6267\u884C OIDC \u767B\u5F55\u3002"
        );
      }
      return null;
    }
    if (session.expiresAt - Date.now() <= REFRESH_SKEW_MS && session.refreshToken) {
      const refreshed = await this.refreshSessionOnce(session.accessToken);
      if (refreshed) {
        return refreshed.accessToken;
      }
      if (authMode === "required") {
        throw new SbbbsApiError(
          401,
          "invalid_token",
          "\u767B\u5F55\u4EE4\u724C\u5DF2\u8FC7\u671F\uFF0C\u8BF7\u91CD\u65B0\u6267\u884C OIDC \u767B\u5F55\u3002"
        );
      }
      return null;
    }
    return session.accessToken;
  }
  async refreshSessionOnce(failedAccessToken) {
    return this.store.withRefreshLock(async (latest) => {
      if (!latest || normalizeBaseUrl(latest.baseUrl) !== this.config.baseUrl) {
        return null;
      }
      if (latest.accessToken !== failedAccessToken && latest.expiresAt - Date.now() > REFRESH_SKEW_MS) {
        return latest;
      }
      if (!latest.refreshToken) {
        await this.store.clear();
        this.onSessionChange?.(null);
        return null;
      }
      try {
        const discovery = await discoverOidc(this.config.baseUrl, this.fetchFn);
        const tokenRes = await refreshOidcToken(
          discovery,
          {
            refreshToken: latest.refreshToken,
            clientId: latest.clientId || this.config.clientId,
            clientSecret: this.config.clientSecret || void 0
          },
          this.fetchFn
        );
        const now = Date.now();
        const updated = {
          ...latest,
          accessToken: tokenRes.access_token,
          refreshToken: tokenRes.refresh_token ?? latest.refreshToken,
          idToken: tokenRes.id_token ?? latest.idToken,
          scope: tokenRes.scope ?? latest.scope,
          expiresAt: now + (tokenRes.expires_in ?? 900) * 1e3,
          updatedAt: now
        };
        await this.store.save(updated);
        this.onSessionChange?.(updated);
        return updated;
      } catch (err) {
        if (err instanceof SbbbsApiError && (err.status === 400 || err.status === 401 || err.code === "invalid_grant")) {
          await this.store.clear();
          this.onSessionChange?.(null);
          return null;
        }
        throw err;
      }
    });
  }
  buildApiUrl(endpointPath, query) {
    const normalizedPath = endpointPath.endsWith("/") ? endpointPath : `${endpointPath}/`;
    const url = new URL(`${this.config.baseUrl}${normalizedPath}`);
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v !== void 0 && v !== "") {
          url.searchParams.set(k, String(v));
        }
      }
    }
    return url.toString();
  }
  async request(method, endpointPath, opts) {
    const url = this.buildApiUrl(endpointPath, opts.query);
    let accessToken = await this.ensureAccessToken(opts.authMode);
    for (let attempt = 0; attempt < 2; attempt++) {
      const headers = {
        Accept: "application/json",
        "User-Agent": "sbbbs-vscode/1.0.0"
      };
      if (accessToken) {
        headers.Authorization = `Bearer ${accessToken}`;
      }
      if (method === "POST") {
        headers["Content-Type"] = "application/json";
      }
      if (opts.idempotencyKey) {
        headers["Idempotency-Key"] = opts.idempotencyKey;
      }
      const res = await this.fetchFn(url, {
        method,
        headers,
        body: method === "POST" ? JSON.stringify(opts.body ?? {}) : void 0,
        signal: AbortSignal.timeout(2e4)
      });
      const text = await res.text();
      let payload;
      if (text) {
        try {
          payload = JSON.parse(text);
        } catch {
          payload = void 0;
        }
      }
      if (res.ok) {
        return payload ?? {};
      }
      const errPayload = payload ?? {};
      const errCode = typeof errPayload.error === "string" ? errPayload.error : `http_${res.status}`;
      const errDesc = typeof errPayload.error_description === "string" ? errPayload.error_description : `\u8BF7\u6C42\u5931\u8D25\uFF08HTTP ${res.status}\uFF09`;
      if (attempt === 0 && accessToken && res.status === 401 && (errCode === "invalid_token" || errCode === "unauthorized")) {
        const refreshed = await this.refreshSessionOnce(accessToken);
        if (refreshed) {
          accessToken = refreshed.accessToken;
          continue;
        }
        if (opts.authMode === "optional") {
          accessToken = null;
          continue;
        }
      }
      const retryAfterHeader = res.headers.get("retry-after");
      const retryAfter = typeof errPayload.retry_after === "number" ? errPayload.retry_after : retryAfterHeader && /^\d+$/.test(retryAfterHeader) ? Number(retryAfterHeader) : void 0;
      throw new SbbbsApiError(res.status, errCode, errDesc, {
        retryAfter,
        remaining: typeof errPayload.remaining === "number" ? errPayload.remaining : void 0,
        postingNoticeUrl: typeof errPayload.posting_notice === "string" ? errPayload.posting_notice : void 0,
        reviewUrl: typeof errPayload.review_url === "string" ? errPayload.review_url : void 0,
        raw: errPayload
      });
    }
    throw new SbbbsApiError(500, "unexpected", "\u8BF7\u6C42\u91CD\u8BD5\u8D85\u51FA\u6B21\u6570");
  }
};

// src/tui/app.ts
var import_node_child_process3 = require("node:child_process");
var fs4 = __toESM(require("node:fs"));
var os2 = __toESM(require("node:os"));
var path4 = __toESM(require("node:path"));

// src/core/htmlToMarkdown.ts
var NAMED_ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  copy: "\xA9",
  reg: "\xAE",
  mdash: "\u2014",
  ndash: "\u2013",
  hellip: "\u2026",
  middot: "\xB7",
  laquo: "\xAB",
  raquo: "\xBB"
};
function decodeHtmlEntities(input) {
  return input.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (full, body) => {
    if (body.startsWith("#x") || body.startsWith("#X")) {
      const code = Number.parseInt(body.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : full;
    }
    if (body.startsWith("#")) {
      const code = Number.parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : full;
    }
    return NAMED_ENTITIES[body] ?? full;
  });
}
function getAttr(attrs, name) {
  const re = new RegExp(
    `(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
    "i"
  );
  const m = attrs.match(re);
  if (!m) {
    return "";
  }
  return decodeHtmlEntities(m[1] ?? m[2] ?? m[3] ?? "").trim();
}
function resolveUrl(raw, baseUrl) {
  const url = raw.trim();
  if (!url) {
    return "";
  }
  if (/^(https?:|mailto:)/i.test(url)) {
    return url;
  }
  if (url.startsWith("//")) {
    return `https:${url}`;
  }
  const cleanBase = baseUrl.replace(/\/+$/, "");
  if (url.startsWith("/")) {
    return `${cleanBase}${url}`;
  }
  return `${cleanBase}/${url}`;
}
function stripTags(html) {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ""));
}
function formatInlineCode(code) {
  const clean = code.replace(/\r?\n/g, " ");
  if (clean.includes("`")) {
    return `\`\` ${clean} \`\``;
  }
  return `\`${clean}\``;
}
function htmlToReaderMarkdown(html, baseUrl = "https://sb.sb") {
  if (!html) {
    return "";
  }
  const placeholders = [];
  let s = convertHtmlInner(html, baseUrl, placeholders);
  for (let i = 0; i < 6; i++) {
    if (!s.includes("\0BLOCK_")) {
      break;
    }
    s = s.replace(/\u0000BLOCK_(\d+)\u0000/g, (_m, idx) => {
      return placeholders[Number(idx)] ?? "";
    });
  }
  return s.split("\n").map((line) => line.replace(/[ \t]+$/g, "")).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
function convertHtmlInner(html, baseUrl, placeholders) {
  let s = html.replace(/\r\n?/g, "\n");
  s = s.replace(/<script\b[\s\S]*?<\/script>/gi, "");
  s = s.replace(/<style\b[\s\S]*?<\/style>/gi, "");
  const stash = (content) => {
    const idx = placeholders.length;
    placeholders.push(content);
    return `\0BLOCK_${idx}\0`;
  };
  s = s.replace(
    /<pre\b[^>]*>\s*<code\b([^>]*)>([\s\S]*?)<\/code>\s*<\/pre>/gi,
    (_m, attrs, inner) => {
      const cls = getAttr(attrs, "class");
      const langMatch = cls.match(/(?:language|lang)-([a-zA-Z0-9_+-]+)/);
      const lang = langMatch ? langMatch[1] : "";
      const text = stripTags(inner).replace(/^\n+|\n+$/g, "");
      return `

${stash(`\`\`\`${lang}
${text}
\`\`\``)}

`;
    }
  );
  s = s.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_m, inner) => {
    const text = stripTags(inner).replace(/^\n+|\n+$/g, "");
    return `

${stash(`\`\`\`
${text}
\`\`\``)}

`;
  });
  s = s.replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_m, inner) => {
    return stash(formatInlineCode(stripTags(inner)));
  });
  s = s.replace(/<img\b([^>]*)>/gi, (_m, attrs) => {
    const cls = ` ${getAttr(attrs, "class")} `;
    const alt = getAttr(attrs, "alt");
    const src = resolveUrl(getAttr(attrs, "src"), baseUrl);
    if (/\bsmoji\b/i.test(cls)) {
      return alt ? `[\u8868\u60C5:${alt}]` : "[\u8868\u60C5]";
    }
    if (/\bemoji\b/i.test(cls)) {
      return alt || "";
    }
    const isHashFilename = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.[a-z0-9]+)?$/i.test(
      alt
    ) || /^[0-9a-f]{16,}(\.[a-z0-9]+)?$/i.test(alt);
    const label = alt && !isHashFilename ? `\u67E5\u770B\u56FE\u7247: ${alt}` : "\u67E5\u770B\u56FE\u7247";
    return src ? stash(`[${label}](${src})`) : `[${label}]`;
  });
  s = s.replace(/<video\b([^>]*)>([\s\S]*?)<\/video>/gi, (_m, attrs, inner) => {
    const srcAttr = getAttr(attrs, "src");
    const sourceMatch = inner.match(/<source\b([^>]*)>/i);
    const src = resolveUrl(
      srcAttr || (sourceMatch ? getAttr(sourceMatch[1], "src") : ""),
      baseUrl
    );
    return src ? `
${stash(`[\u64AD\u653E\u89C6\u9891](${src})`)}
` : "\n[\u89C6\u9891]\n";
  });
  s = s.replace(/<audio\b([^>]*)>([\s\S]*?)<\/audio>/gi, (_m, attrs, inner) => {
    const srcAttr = getAttr(attrs, "src");
    const sourceMatch = inner.match(/<source\b([^>]*)>/i);
    const src = resolveUrl(
      srcAttr || (sourceMatch ? getAttr(sourceMatch[1], "src") : ""),
      baseUrl
    );
    return src ? `
${stash(`[\u64AD\u653E\u97F3\u9891](${src})`)}
` : "\n[\u97F3\u9891]\n";
  });
  s = s.replace(/<table\b[^>]*>([\s\S]*?)<\/table>/gi, (_m, tableHtml) => {
    const rows = [];
    const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let rm;
    while ((rm = rowRe.exec(tableHtml)) !== null) {
      const cells = [];
      const cellRe = /<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi;
      let cm;
      while ((cm = cellRe.exec(rm[1])) !== null) {
        const cellMd = convertHtmlInner(cm[1], baseUrl, placeholders).replace(/\n+/g, " ").replace(/\|/g, "\\|").trim();
        cells.push(cellMd);
      }
      if (cells.length > 0) {
        rows.push(cells);
      }
    }
    if (rows.length === 0) {
      return "";
    }
    const cols = Math.max(...rows.map((r) => r.length));
    const padRow = (r) => `| ${Array.from({ length: cols }, (_, i) => r[i] ?? "").join(" | ")} |`;
    const lines = [
      padRow(rows[0]),
      `| ${Array.from({ length: cols }, () => "---").join(" | ")} |`,
      ...rows.slice(1).map(padRow)
    ];
    return `

${stash(lines.join("\n"))}

`;
  });
  s = s.replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, (_m, inner) => {
    const innerMd = convertHtmlInner(inner, baseUrl, placeholders).trim();
    if (!innerMd) {
      return "";
    }
    const quoted = innerMd.split("\n").map((line) => line.trim() ? `> ${line}` : ">").join("\n");
    return `

${stash(quoted)}

`;
  });
  s = s.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, lvl, inner) => {
    const level = Math.min(6, Number(lvl) + 2);
    const text = stripTags(inner).replace(/\s+/g, " ").trim();
    return text ? `

${"#".repeat(level)} ${text}

` : "";
  });
  s = s.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (_m, attrs, inner) => {
    const href = resolveUrl(getAttr(attrs, "href"), baseUrl);
    const text = inner.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    const decodedText = decodeHtmlEntities(text);
    if (!href) {
      return decodedText;
    }
    if (!decodedText) {
      return stash(`[${href}](${href})`);
    }
    if (/^\u0000BLOCK_\d+\u0000$/.test(decodedText)) {
      return decodedText;
    }
    return stash(`[${decodedText}](${href})`);
  });
  s = s.replace(/<ol\b[^>]*>([\s\S]*?)<\/ol>/gi, (_m, inner) => {
    let idx = 0;
    const body = inner.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_lm, li) => {
      idx += 1;
      const itemText = convertHtmlInner(li, baseUrl, placeholders).trim().replace(/\n/g, "\n   ");
      return `
${idx}. ${itemText}`;
    });
    return `

${body.trim()}

`;
  });
  s = s.replace(/<ul\b[^>]*>([\s\S]*?)<\/ul>/gi, (_m, inner) => {
    const body = inner.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_lm, li) => {
      const itemText = convertHtmlInner(li, baseUrl, placeholders).trim().replace(/\n/g, "\n  ");
      return `
- ${itemText}`;
    });
    return `

${body.trim()}

`;
  });
  s = s.replace(/<(?:strong|b)\b[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, (_m, inner) => {
    const t = inner.trim();
    return t ? `**${t}**` : "";
  });
  s = s.replace(/<(?:em|i)\b[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, (_m, inner) => {
    const t = inner.trim();
    return t ? `*${t}*` : "";
  });
  s = s.replace(/<(?:del|s)\b[^>]*>([\s\S]*?)<\/(?:del|s)>/gi, (_m, inner) => {
    const t = inner.trim();
    return t ? `~~${t}~~` : "";
  });
  s = s.replace(/<hr\b[^>]*\/?>/gi, "\n\n---\n\n");
  s = s.replace(/<br\b[^>]*\/?>/gi, "\n");
  s = s.replace(/<\/(?:p|div|section|article|header|footer|figure|figcaption)>/gi, "\n\n");
  s = s.replace(/<(?:p|div|section|article|header|footer|figure|figcaption)\b[^>]*>/gi, "");
  s = s.replace(/<[^>]+>/g, "");
  s = decodeHtmlEntities(s);
  return s.split("\n").map((line) => line.replace(/[ \t]+$/g, "")).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
function htmlToPlainText(html, baseUrl = "https://sb.sb") {
  return htmlToReaderMarkdown(html, baseUrl).replace(/```[\s\S]*?```/g, "[\u4EE3\u7801\u5757]").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[*_~`#>]/g, "").replace(/\s+/g, " ").trim();
}

// src/core/format.ts
function formatAuthorName(author) {
  return author?.username || "\u706B\u661F\u4EBA";
}
function formatFloorReplyPrefix(author, floorNo) {
  return `@${formatAuthorName(author)} #${floorNo} `;
}
function formatLocalDateTime(iso) {
  if (!iso) {
    return "";
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return iso;
  }
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}
function formatRelativeTime(iso, nowMs = Date.now()) {
  if (!iso) {
    return "";
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return iso;
  }
  const diffSec = Math.floor((nowMs - d.getTime()) / 1e3);
  if (diffSec < 60) {
    return "\u521A\u521A";
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return `${diffMin}\u5206\u949F\u524D`;
  }
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) {
    return `${diffHour}\u5C0F\u65F6\u524D`;
  }
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 30) {
    return `${diffDay}\u5929\u524D`;
  }
  return formatLocalDateTime(iso);
}
function formatTopicBadges(topic) {
  const badges = [];
  if (topic.pinned_here || topic.pinned) {
    badges.push("\u7F6E\u9876");
  }
  if (topic.featured) {
    badges.push("\u7CBE\u534E");
  }
  if (topic.closed) {
    badges.push("\u5DF2\u5173\u95ED");
  }
  if (topic.kind) {
    const kindMap = {
      poll: "\u6295\u7968",
      bounty: "\u60AC\u8D4F",
      prize: "\u62BD\u5956",
      redpacket: "\u7EA2\u5305"
    };
    badges.push(kindMap[topic.kind] ?? topic.kind);
  }
  if (topic.replied) {
    badges.push("\u5DF2\u56DE");
  }
  if (topic.market?.tags?.length) {
    for (const t of topic.market.tags) {
      if (t.label) {
        badges.push(t.label);
      }
    }
  }
  return badges;
}
function renderAuthorMeta(author, isOp) {
  const name = formatAuthorName(author);
  const tags = [];
  if (author?.uid) {
    tags.push(`#${author.uid}`);
  }
  if (typeof author?.level === "number") {
    tags.push(`Lv.${author.level}`);
  }
  if (isOp) {
    tags.push("\u697C\u4E3B");
  }
  if (author?.is_staff) {
    tags.push("\u7BA1\u7406");
  }
  return tags.length > 0 ? `**${name}** (${tags.join(" \xB7 ")})` : `**${name}**`;
}
function renderDeletedText(deletedBy) {
  if (deletedBy === "author") {
    return "*(\u8BE5\u697C\u5C42\u5DF2\u7531\u4F5C\u8005\u5220\u9664)*";
  }
  if (deletedBy === "staff") {
    return "*(\u8BE5\u697C\u5C42\u5DF2\u7531\u7248\u4E3B\u5220\u9664)*";
  }
  return "*(\u8BE5\u697C\u5C42\u5DF2\u5220\u9664)*";
}
function buildTopicDocument(state, baseUrl = "https://sb.sb") {
  const lines = [];
  const anchors = [];
  const lineToTarget = /* @__PURE__ */ new Map();
  const commentableLines = /* @__PURE__ */ new Set();
  const pushLines = (text) => {
    const start = lines.length;
    for (const l of text.split("\n")) {
      lines.push(l);
    }
    return start;
  };
  const { detail } = state;
  const badges = formatTopicBadges(detail);
  const badgePrefix = badges.length > 0 ? `[${badges.join("][")}] ` : "";
  const topicHeaderLine = pushLines("");
  pushLines("");
  pushLines(`# ${badgePrefix}${detail.title}`);
  const metaParts = [
    `\u7248\u5757: ${detail.forum?.name || ""}`,
    `\u4F5C\u8005: ${renderAuthorMeta(detail.author, true)}`,
    `\u53D1\u5E03: ${formatLocalDateTime(detail.created_at)}`,
    `\u56DE\u590D: ${detail.reply_count}`,
    `\u6D4F\u89C8: ${detail.view_count}`
  ];
  if (detail.edited_at) {
    metaParts.push(`\u7F16\u8F91: ${formatLocalDateTime(detail.edited_at)}`);
  }
  if (detail.device) {
    metaParts.push(`\u6765\u81EA ${detail.device}`);
  }
  pushLines("");
  pushLines(`> ${metaParts.join(" | ")}`);
  if (detail.kind) {
    pushLines(
      `> *\u63D0\u793A\uFF1A\u8FD9\u662F\u4E00\u4E2A\u7279\u6B8A\u7C7B\u578B\u8D34\u5B50\uFF08${detail.kind}\uFF09\uFF0C\u5B8C\u6574\u4EA4\u4E92\u53EF\u4F7F\u7528\u53F3\u4E0A\u89D2\u300C\u5728\u6D4F\u89C8\u5668\u4E2D\u6253\u5F00\u539F\u8D34\u300D\u3002*`
    );
  }
  if (detail.closed) {
    pushLines("> *\u8BE5\u4E3B\u9898\u5DF2\u5173\u95ED\uFF0C\u65E0\u6CD5\u7EE7\u7EED\u56DE\u590D\u3002*");
  } else if (detail.poster_sanctioned) {
    pushLines("> *\u697C\u4E3B\u5F53\u524D\u5904\u4E8E\u53D7\u9650\u72B6\u6001\uFF0C\u65E0\u6CD5\u56DE\u590D\u6B64\u8D34\u3002*");
  }
  pushLines("");
  if (detail.locked) {
    pushLines("*(\u8BE5\u4E3B\u9898\u5BF9\u8BBF\u5BA2\u4E0D\u53EF\u89C1\uFF0C\u8BF7\u5148\u6267\u884C OIDC \u767B\u5F55\u67E5\u770B\u6B63\u6587\u4E0E\u56DE\u590D\u3002)*");
  } else {
    const bodyMd = htmlToReaderMarkdown(detail.body_html, baseUrl);
    pushLines(bodyMd || "*(\u65E0\u6B63\u6587\u5185\u5BB9)*");
  }
  pushLines("");
  const topicReplyAnchorLine = pushLines(
    detail.can_reply ? "---" : "---"
  );
  if (detail.can_reply) {
    commentableLines.add(topicReplyAnchorLine);
    lineToTarget.set(topicReplyAnchorLine, { kind: "topic" });
  }
  if (detail.pinned_replies && detail.pinned_replies.length > 0) {
    pushLines("");
    pushLines(`### \u7F6E\u9876\u56DE\u8D34 (${detail.pinned_replies.length})`);
    for (const r of detail.pinned_replies) {
      const snippet = htmlToReaderMarkdown(r.body_html || "", baseUrl).split("\n").map((l) => `> ${l}`).join("\n");
      pushLines(`> **#${r.no}** ${formatAuthorName(r.author)} \xB7 ${formatRelativeTime(r.created_at)}`);
      pushLines(snippet);
      pushLines("");
    }
  }
  pushLines("");
  const layoutLabel = state.layout === "tree" ? "\u697C\u4E2D\u697C" : "\u5E73\u94FA";
  pushLines(
    `## \u56DE\u590D\u5217\u8868\uFF08\u5171 ${detail.reply_count} \u6761 \xB7 ${layoutLabel} \xB7 \u70B9\u51FB\u697C\u5C42\u884C\u53F7\u65C1 + \u53EF\u76F4\u63A5\u56DE\u590D\u8BE5\u697C\uFF09`
  );
  if (detail.can_reply) {
    const sectionHeaderLine = lines.length - 1;
    commentableLines.add(sectionHeaderLine);
    lineToTarget.set(sectionHeaderLine, { kind: "topic" });
  }
  if (state.items.length === 0) {
    pushLines("");
    pushLines("*(\u6682\u65E0\u56DE\u590D)*");
  } else {
    for (const item of state.items) {
      pushLines("");
      const startLine = lines.length;
      const authorName = formatAuthorName(item.author);
      if (item.deleted) {
        const headerLine = pushLines(`### #${item.no} ${renderDeletedText(item.deleted_by)}`);
        anchors.push({
          replyId: item.id,
          floorNo: item.no,
          rootNo: item.root_no || item.no,
          authorName,
          headerLine,
          startLine,
          endLine: headerLine,
          isSubReply: false,
          isDeleted: true
        });
      } else {
        const timeStr = formatRelativeTime(item.created_at);
        const deviceStr = item.device ? ` \xB7 \u6765\u81EA ${item.device}` : "";
        const parentHint = state.layout === "flat" && item.parent_no > 0 ? ` \u56DE\u590D #${item.parent_no}` : "";
        const headerLine = pushLines(
          `### #${item.no} ${renderAuthorMeta(item.author, item.is_op)}${parentHint} \xB7 ${timeStr}${deviceStr}`
        );
        pushLines("");
        const replyMd = htmlToReaderMarkdown(item.body_html || "", baseUrl);
        pushLines(replyMd || "*(\u65E0\u5185\u5BB9)*");
        const endLine = lines.length - 1;
        const target = {
          kind: "reply",
          floorNo: item.no,
          authorName,
          replyId: item.id
        };
        if (detail.can_reply) {
          commentableLines.add(headerLine);
          lineToTarget.set(headerLine, target);
          if (endLine !== headerLine) {
            commentableLines.add(endLine);
            lineToTarget.set(endLine, target);
          }
        }
        const anchor = {
          replyId: item.id,
          floorNo: item.no,
          rootNo: item.no,
          authorName,
          headerLine,
          startLine,
          endLine,
          isSubReply: false,
          isDeleted: false
        };
        if (state.layout === "tree" && item.box && item.box.replies.length > 0) {
          pushLines("");
          for (const sub of item.box.replies) {
            const subStart = lines.length;
            const subAuthor = formatAuthorName(sub.author);
            if (sub.deleted) {
              const subLine2 = pushLines(
                `> **#${sub.no}** ${renderDeletedText(sub.deleted_by)}`
              );
              anchors.push({
                replyId: sub.id,
                floorNo: sub.no,
                rootNo: item.no,
                authorName: subAuthor,
                headerLine: subLine2,
                startLine: subStart,
                endLine: subLine2,
                isSubReply: true,
                isDeleted: true
              });
              continue;
            }
            const toPart = sub.to ? ` \u56DE\u590D **${formatAuthorName(sub.to)}**` : "";
            const opTag = sub.is_op ? " [\u697C\u4E3B]" : "";
            const subText = htmlToReaderMarkdown(sub.body_html || "", baseUrl).replace(/\n+/g, " ").trim();
            const subLine = pushLines(
              `> **#${sub.no}** **${subAuthor}**${opTag}${toPart} (${formatRelativeTime(
                sub.created_at
              )}): ${subText}`
            );
            if (detail.can_reply) {
              commentableLines.add(subLine);
              lineToTarget.set(subLine, {
                kind: "reply",
                floorNo: sub.no,
                authorName: subAuthor,
                replyId: sub.id
              });
            }
            anchors.push({
              replyId: sub.id,
              floorNo: sub.no,
              rootNo: item.no,
              authorName: subAuthor,
              headerLine: subLine,
              startLine: subStart,
              endLine: subLine,
              isSubReply: true,
              isDeleted: false
            });
          }
          if (item.box.next) {
            const expandLine = pushLines(
              `> *\u2026\u2026 \u8BE5\u697C\u8FD8\u6709\u66F4\u591A\u697C\u4E2D\u697C\u56DE\u590D\uFF08\u5F53\u524D\u5DF2\u52A0\u8F7D ${item.box.replies.length}/${item.box.total} \u6761\uFF09\uFF0C\u70B9\u51FB\u4E0A\u65B9 CodeLens \u5C55\u5F00 \u2026\u2026*`
            );
            anchor.boxExpandLine = expandLine;
            anchor.boxLoadedCount = item.box.replies.length;
            anchor.boxTotalCount = item.box.total;
            anchor.hasMoreBox = true;
          }
        } else if (state.layout === "tree" && item.box && item.box.total > 0 && item.box.next) {
          const expandLine = pushLines(
            `> *\u2026\u2026 \u8BE5\u697C\u5171\u6709 ${item.box.total} \u6761\u697C\u4E2D\u697C\u56DE\u590D\uFF0C\u70B9\u51FB\u4E0A\u65B9 CodeLens \u5C55\u5F00 \u2026\u2026*`
          );
          anchor.boxExpandLine = expandLine;
          anchor.boxLoadedCount = item.box.replies.length;
          anchor.boxTotalCount = item.box.total;
          anchor.hasMoreBox = true;
        }
        anchors.push(anchor);
      }
      pushLines("");
      pushLines("---");
    }
  }
  let loadMoreFloorsLine = null;
  if (state.nextCursor) {
    pushLines("");
    pushLines("");
    loadMoreFloorsLine = pushLines(
      `> \u8FD8\u6709\u66F4\u591A\u697C\u5C42\u672A\u52A0\u8F7D\uFF08\u5DF2\u52A0\u8F7D ${state.items.length}/${detail.floor_count}\uFF09\uFF0C\u53EF\u70B9\u51FB\u6B64\u5904 CodeLens \u6216\u6267\u884C\u300C\u70E7\u997C\u8BBA\u575B: \u52A0\u8F7D\u66F4\u591A\u697C\u5C42\u300D\u3002`
    );
  }
  pushLines("");
  const topicFooterLine = pushLines("");
  const images = [];
  const imageLinkRe = /\[(查看图片(?::[^\]]*)?)\]\((https?:\/\/[^)\s]+)\)/g;
  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const lineText = lines[lineIdx];
    imageLinkRe.lastIndex = 0;
    let m;
    while ((m = imageLinkRe.exec(lineText)) !== null) {
      images.push({
        line: lineIdx,
        label: m[1],
        url: m[2],
        labelStart: m.index,
        labelEnd: m.index + m[1].length + 2
        // covers `[查看图片...]`
      });
    }
  }
  return {
    markdown: lines.join("\n"),
    topicHeaderLine,
    topicFooterLine,
    topicReplyAnchorLine,
    loadMoreFloorsLine,
    anchors,
    images,
    commentableLines: Array.from(commentableLines).sort((a, b) => a - b),
    lineToTarget
  };
}

// src/core/readTracker.ts
var fs3 = __toESM(require("node:fs"));
var path3 = __toESM(require("node:path"));
var MAX_TRACKED_IDS = 300;
var NotificationReadTracker = class {
  dir;
  filePath;
  accountKey = "";
  ids = /* @__PURE__ */ new Set();
  constructor(dir = getConfigDir()) {
    this.dir = dir;
    this.filePath = path3.join(dir, "read_notifications.json");
  }
  setAccount(accountKey) {
    if (accountKey === this.accountKey) {
      return;
    }
    this.accountKey = accountKey;
    this.ids.clear();
    if (!accountKey) {
      return;
    }
    this.loadFromDisk();
  }
  isRead(item) {
    return item.read || this.ids.has(item.id);
  }
  computeEffectiveUnread(serverUnread, items) {
    if (serverUnread <= 0) {
      return 0;
    }
    let locallyDismissed = 0;
    for (const item of items) {
      if (!item.read && this.ids.has(item.id)) {
        locallyDismissed += 1;
      }
    }
    return Math.max(0, serverUnread - locallyDismissed);
  }
  markViewed(id) {
    if (this.ids.has(id)) {
      return false;
    }
    this.ids.add(id);
    if (this.ids.size > MAX_TRACKED_IDS) {
      const trimmed = Array.from(this.ids).slice(-MAX_TRACKED_IDS);
      this.ids = new Set(trimmed);
    }
    this.saveToDisk();
    return true;
  }
  pruneFromServer(items, serverUnread) {
    if (serverUnread <= 0) {
      if (this.ids.size > 0) {
        this.ids.clear();
        this.saveToDisk();
      }
      return;
    }
    let changed = false;
    for (const item of items) {
      if (item.read && this.ids.delete(item.id)) {
        changed = true;
      }
    }
    if (changed) {
      this.saveToDisk();
    }
  }
  clear() {
    this.ids.clear();
    try {
      if (fs3.existsSync(this.filePath)) {
        fs3.unlinkSync(this.filePath);
      }
    } catch {
    }
  }
  loadFromDisk() {
    try {
      if (!fs3.existsSync(this.filePath)) {
        return;
      }
      const raw = fs3.readFileSync(this.filePath, "utf8");
      const parsed = JSON.parse(raw);
      if (parsed && parsed.accountKey === this.accountKey && Array.isArray(parsed.ids)) {
        this.ids = new Set(
          parsed.ids.filter((n) => typeof n === "number" && Number.isFinite(n))
        );
      }
    } catch {
    }
  }
  saveToDisk() {
    if (!this.accountKey) {
      return;
    }
    try {
      ensureConfigDir(this.dir);
      const data = {
        accountKey: this.accountKey,
        ids: Array.from(this.ids)
      };
      const tmp = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
      fs3.writeFileSync(tmp, JSON.stringify(data), {
        encoding: "utf8",
        mode: 384
      });
      try {
        fs3.renameSync(tmp, this.filePath);
      } catch {
        fs3.copyFileSync(tmp, this.filePath);
        try {
          fs3.unlinkSync(tmp);
        } catch {
        }
      }
    } catch {
    }
  }
};

// src/tui/input.ts
function decodeCsiModifiers(modStr) {
  if (!modStr) {
    return { shift: false, meta: false, ctrl: false };
  }
  const mod = Number.parseInt(modStr.split(":")[0], 10);
  if (!Number.isFinite(mod) || mod <= 1) {
    return { shift: false, meta: false, ctrl: false };
  }
  const bits = mod - 1;
  return {
    shift: Boolean(bits & 1),
    meta: Boolean(bits & 2),
    ctrl: Boolean(bits & 4)
  };
}
function parseInputChunk(buf) {
  const str = buf.toString("utf8");
  const events = [];
  let i = 0;
  while (i < str.length) {
    const ch = str[i];
    const code = ch.charCodeAt(0);
    if (code === 27) {
      if (i + 1 >= str.length) {
        events.push({
          name: "escape",
          char: "",
          ctrl: false,
          shift: false,
          meta: false,
          raw: "\x1B"
        });
        i += 1;
        continue;
      }
      const next = str[i + 1];
      if (next === "[") {
        const rest = str.slice(i + 2);
        const m = rest.match(/^([0-9;:]*)([A-Za-z~])/);
        if (m) {
          const params = m[1];
          const final = m[2];
          const consumed = 2 + m[0].length;
          const raw = str.slice(i, i + consumed);
          i += consumed;
          const parts = params ? params.split(";") : [];
          if (final === "u") {
            const keyCode = Number.parseInt(parts[0]?.split(":")[0] || "", 10);
            const mods2 = decodeCsiModifiers(parts[1]);
            if (keyCode === 13) {
              events.push({
                name: "enter",
                char: mods2.ctrl ? "" : "\n",
                ctrl: mods2.ctrl,
                shift: mods2.shift,
                meta: mods2.meta,
                raw
              });
              continue;
            }
            if (keyCode === 9) {
              events.push({
                name: "tab",
                char: mods2.ctrl || mods2.shift ? "" : "	",
                ctrl: mods2.ctrl,
                shift: mods2.shift,
                meta: mods2.meta,
                raw
              });
              continue;
            }
            if (keyCode === 27) {
              events.push({
                name: "escape",
                char: "",
                ctrl: mods2.ctrl,
                shift: mods2.shift,
                meta: mods2.meta,
                raw
              });
              continue;
            }
            if (keyCode === 127 || keyCode === 8) {
              events.push({
                name: "backspace",
                char: "",
                ctrl: mods2.ctrl,
                shift: mods2.shift,
                meta: mods2.meta,
                raw
              });
              continue;
            }
            if (Number.isFinite(keyCode) && keyCode >= 32) {
              const glyph2 = String.fromCodePoint(keyCode);
              events.push({
                name: mods2.ctrl ? glyph2.toLowerCase() : glyph2,
                char: mods2.ctrl ? "" : glyph2,
                ctrl: mods2.ctrl,
                shift: mods2.shift,
                meta: mods2.meta,
                raw
              });
              continue;
            }
          }
          if (final === "~" && parts[0] === "27" && parts.length >= 3) {
            const mods2 = decodeCsiModifiers(parts[1]);
            const keyCode = Number.parseInt(parts[2], 10);
            if (keyCode === 13) {
              events.push({
                name: "enter",
                char: mods2.ctrl ? "" : "\n",
                ctrl: mods2.ctrl,
                shift: mods2.shift,
                meta: mods2.meta,
                raw
              });
              continue;
            }
            if (keyCode === 27) {
              events.push({
                name: "escape",
                char: "",
                ctrl: mods2.ctrl,
                shift: mods2.shift,
                meta: mods2.meta,
                raw
              });
              continue;
            }
          }
          const mods = parts.length >= 2 ? decodeCsiModifiers(parts[1]) : { shift: false, meta: false, ctrl: false };
          let name = "unknown";
          let shift = mods.shift;
          if (final === "A") name = "up";
          else if (final === "B") name = "down";
          else if (final === "C") name = "right";
          else if (final === "D") name = "left";
          else if (final === "H") name = "home";
          else if (final === "F") name = "end";
          else if (final === "Z") {
            name = "tab";
            shift = true;
          } else if (final === "~") {
            const firstNum = parts[0];
            if (firstNum === "1" || firstNum === "7") name = "home";
            else if (firstNum === "4" || firstNum === "8") name = "end";
            else if (firstNum === "3") name = "delete";
            else if (firstNum === "5") name = "pageup";
            else if (firstNum === "6") name = "pagedown";
          }
          events.push({
            name,
            char: "",
            ctrl: mods.ctrl,
            shift,
            meta: mods.meta,
            raw
          });
          continue;
        }
      } else if (next === "O" && i + 2 < str.length) {
        const final = str[i + 2];
        const raw = str.slice(i, i + 3);
        i += 3;
        const map = {
          A: "up",
          B: "down",
          C: "right",
          D: "left",
          H: "home",
          F: "end",
          M: "enter"
        };
        events.push({
          name: map[final] ?? "unknown",
          char: final === "M" ? "\n" : "",
          ctrl: false,
          shift: false,
          meta: false,
          raw
        });
        continue;
      }
      events.push({
        name: "escape",
        char: "",
        ctrl: false,
        shift: false,
        meta: false,
        raw: "\x1B"
      });
      i += 1;
      continue;
    }
    if (code === 13) {
      const hasLf = i + 1 < str.length && str.charCodeAt(i + 1) === 10;
      events.push({
        name: "enter",
        char: "\n",
        ctrl: false,
        shift: false,
        meta: false,
        raw: hasLf ? "\r\n" : "\r"
      });
      i += hasLf ? 2 : 1;
      continue;
    }
    if (code === 10) {
      const isCtrlEnter = str.length === 1;
      events.push({
        name: "enter",
        char: isCtrlEnter ? "" : "\n",
        ctrl: isCtrlEnter,
        shift: false,
        meta: false,
        raw: ch
      });
      i += 1;
      continue;
    }
    if (code === 9) {
      events.push({
        name: "tab",
        char: "	",
        ctrl: false,
        shift: false,
        meta: false,
        raw: ch
      });
      i += 1;
      continue;
    }
    if (code === 127 || code === 8) {
      events.push({
        name: "backspace",
        char: "",
        ctrl: false,
        shift: false,
        meta: false,
        raw: ch
      });
      i += 1;
      continue;
    }
    if (code >= 1 && code <= 26) {
      const letter = String.fromCharCode(code + 96);
      events.push({
        name: letter,
        char: "",
        ctrl: true,
        shift: false,
        meta: false,
        raw: ch
      });
      i += 1;
      continue;
    }
    const cp = str.codePointAt(i);
    const glyph = String.fromCodePoint(cp);
    i += glyph.length;
    events.push({
      name: glyph,
      char: glyph,
      ctrl: false,
      shift: glyph.length === 1 && glyph >= "A" && glyph <= "Z",
      meta: false,
      raw: glyph
    });
  }
  return events;
}

// src/tui/width.ts
var ANSI_RE = /\x1b\[[0-9;?]*[A-Za-z]/g;
function stripAnsi(str) {
  return str.replace(ANSI_RE, "");
}
function isFullWidthCodePoint(cp) {
  if (cp < 4352) {
    return false;
  }
  return (
    // Hangul Jamo
    cp >= 4352 && cp <= 4447 || cp === 9001 || cp === 9002 || // CJK Radicals, Ideographic, Hiragana, Katakana, Bopomofo, Hangul, CJK Unified
    cp >= 11904 && cp <= 12350 || cp >= 12352 && cp <= 42191 || cp >= 43360 && cp <= 43391 || cp >= 44032 && cp <= 55203 || cp >= 63744 && cp <= 64255 || cp >= 65040 && cp <= 65049 || cp >= 65072 && cp <= 65135 || cp >= 65281 && cp <= 65376 || cp >= 65504 && cp <= 65510 || // Emoji & CJK Extensions
    cp >= 127744 && cp <= 129791 || cp >= 131072 && cp <= 262141
  );
}
function isZeroWidthCodePoint(cp) {
  return cp === 0 || cp < 32 || cp >= 127 && cp < 160 || // Combining diacritical marks
  cp >= 768 && cp <= 879 || cp >= 6832 && cp <= 6911 || cp >= 7616 && cp <= 7679 || cp >= 8400 && cp <= 8447 || cp >= 65024 && cp <= 65039 || // Variation selectors
  cp >= 65056 && cp <= 65071 || cp === 8203 || // ZWSP
  cp === 8204 || // ZWNJ
  cp === 8205 || // ZWJ
  cp === 65279;
}
function charWidth(cp) {
  if (isZeroWidthCodePoint(cp)) {
    return 0;
  }
  return isFullWidthCodePoint(cp) ? 2 : 1;
}
function stringWidth(str) {
  const plain = stripAnsi(str);
  let width = 0;
  for (const ch of plain) {
    const cp = ch.codePointAt(0);
    if (cp !== void 0) {
      width += charWidth(cp);
    }
  }
  return width;
}
function truncateWidth(str, maxCols, ellipsis = "\u2026") {
  if (maxCols <= 0) {
    return "";
  }
  const plain = stripAnsi(str).replace(/\r?\n/g, " ");
  if (stringWidth(plain) <= maxCols) {
    return plain;
  }
  const ellipsisWidth = stringWidth(ellipsis);
  const limit = Math.max(0, maxCols - ellipsisWidth);
  let out = "";
  let used = 0;
  for (const ch of plain) {
    const cp = ch.codePointAt(0);
    const w = cp !== void 0 ? charWidth(cp) : 1;
    if (used + w > limit) {
      break;
    }
    out += ch;
    used += w;
  }
  return out + ellipsis;
}
function padEndWidth(str, targetCols) {
  const w = stringWidth(str);
  if (w >= targetCols) {
    return str;
  }
  return str + " ".repeat(targetCols - w);
}
function wrapText(text, maxCols) {
  const cols = Math.max(10, maxCols);
  const result = [];
  for (const rawLine of text.replace(/\r\n?/g, "\n").split("\n")) {
    if (rawLine === "") {
      result.push("");
      continue;
    }
    let current = "";
    let used = 0;
    for (const ch of rawLine) {
      const expanded = ch === "	" ? "  " : ch;
      for (const c of expanded) {
        const cp = c.codePointAt(0);
        const w = cp !== void 0 ? charWidth(cp) : 1;
        if (used + w > cols && current.length > 0) {
          result.push(current);
          current = c;
          used = w;
        } else {
          current += c;
          used += w;
        }
      }
    }
    result.push(current);
  }
  return result;
}

// src/tui/screen.ts
var ANSI = {
  reset: "\x1B[0m",
  bold: "\x1B[1m",
  dim: "\x1B[2m",
  inverse: "\x1B[7m",
  fgCyan: "\x1B[36m",
  fgGreen: "\x1B[32m",
  fgYellow: "\x1B[33m",
  fgRed: "\x1B[31m",
  fgGray: "\x1B[90m",
  fgWhite: "\x1B[97m",
  bgBlue: "\x1B[44m",
  bgGray: "\x1B[100m",
  altScreenOn: "\x1B[?1049h",
  altScreenOff: "\x1B[?1049l",
  modifyOtherKeysOn: "\x1B[>4;1m",
  modifyOtherKeysOff: "\x1B[>4;0m",
  cursorHide: "\x1B[?25l",
  cursorShow: "\x1B[?25h",
  clearScreen: "\x1B[2J",
  home: "\x1B[H",
  clearLine: "\x1B[2K"
};
function style(text, ...codes) {
  if (codes.length === 0) {
    return text;
  }
  return `${codes.join("")}${text}${ANSI.reset}`;
}
var TerminalScreen = class {
  active = false;
  resizeHandler;
  get cols() {
    return Math.max(40, process.stdout.columns || 100);
  }
  get rows() {
    return Math.max(12, process.stdout.rows || 30);
  }
  enter(onResize) {
    if (this.active) {
      return;
    }
    this.active = true;
    this.resizeHandler = onResize;
    process.stdout.on("resize", onResize);
    if (process.stdin.isTTY) {
      process.stdin.setRawMode(true);
    }
    process.stdin.resume();
    process.stdout.write(
      ANSI.altScreenOn + ANSI.modifyOtherKeysOn + ANSI.cursorHide + ANSI.clearScreen + ANSI.home
    );
  }
  suspend() {
    if (!this.active) {
      return;
    }
    if (process.stdin.isTTY) {
      process.stdin.setRawMode(false);
    }
    process.stdin.pause();
    process.stdout.write(
      ANSI.modifyOtherKeysOff + ANSI.cursorShow + ANSI.altScreenOff
    );
  }
  resume() {
    if (!this.active) {
      return;
    }
    if (process.stdin.isTTY) {
      process.stdin.setRawMode(true);
    }
    process.stdin.resume();
    process.stdout.write(
      ANSI.altScreenOn + ANSI.modifyOtherKeysOn + ANSI.cursorHide + ANSI.clearScreen + ANSI.home
    );
  }
  leave() {
    if (!this.active) {
      return;
    }
    this.active = false;
    if (this.resizeHandler) {
      process.stdout.off("resize", this.resizeHandler);
      this.resizeHandler = void 0;
    }
    if (process.stdin.isTTY) {
      try {
        process.stdin.setRawMode(false);
      } catch {
      }
    }
    process.stdin.pause();
    process.stdout.write(
      ANSI.reset + ANSI.modifyOtherKeysOff + ANSI.cursorShow + ANSI.altScreenOff
    );
  }
  render(lines, showCursorAt) {
    if (!this.active) {
      return;
    }
    const maxRows = this.rows;
    const maxCols = this.cols;
    const out = [ANSI.cursorHide, ANSI.home];
    for (let r = 0; r < maxRows; r++) {
      const line = lines[r] ?? "";
      out.push(`\x1B[${r + 1};1H${ANSI.clearLine}${line}`);
    }
    if (showCursorAt) {
      const rr = Math.min(maxRows, Math.max(1, showCursorAt.row + 1));
      const cc = Math.min(maxCols, Math.max(1, showCursorAt.col + 1));
      out.push(`\x1B[${rr};${cc}H${ANSI.cursorShow}`);
    }
    process.stdout.write(out.join(""));
  }
  bar(left, right, bg = ANSI.inverse) {
    const width = this.cols;
    const rightStr = right ? ` ${right} ` : "";
    const rightTrunc = rightStr ? truncateWidth(rightStr, Math.floor(width / 2)) : "";
    const rightCols = stringWidth(rightTrunc);
    const leftBudget = Math.max(8, width - rightCols);
    const leftTrunc = truncateWidth(` ${left}`, leftBudget);
    const full = padEndWidth(leftTrunc, Math.max(0, width - rightCols)) + rightTrunc;
    return style(padEndWidth(full, width), bg);
  }
};

// src/tui/app.ts
var SbbbsTuiApp = class {
  constructor(client, options) {
    this.client = client;
    this.initialTopicId = options?.initialTopicId;
  }
  screen = new TerminalScreen();
  running = false;
  exitResolve;
  // View navigation
  view = "topics";
  returnViewFromDetail = "topics";
  modal = null;
  // Session & notifications metadata
  signedIn = false;
  username = "";
  unreadNotifications = 0;
  // Status bar message
  statusMessage = "";
  statusIsError = false;
  busy = false;
  pendingG = false;
  // Topic list state
  boards = [
    { slug: "", name: "\u5168\u90E8\u7248\u5757", kind: "", description: "\u9996\u9875\u5168\u7AD9\u4E3B\u9898" },
    {
      slug: "",
      name: "\u4ECA\u65E5\u70ED\u8BAE",
      kind: "hot",
      description: "\u5F53\u5929\u56DE\u590D\u6700\u591A\u7684 30 \u4E2A\u4E3B\u9898"
    }
  ];
  rawForums = [];
  currentBoard = this.boards[0];
  currentSort = "comment";
  topics = [];
  topicsNext = "";
  topicIndex = 0;
  topicScroll = 0;
  // Board picker state
  boardIndex = 0;
  // Detail state
  topicState = null;
  detailLines = [];
  detailAnchors = [];
  detailFloorRowMap = /* @__PURE__ */ new Map();
  detailScroll = 0;
  activeFloorIdx = -1;
  // -1 means main topic target
  // Notifications state
  readTracker = new NotificationReadTracker();
  notifications = [];
  serverUnreadNotifications = 0;
  notificationsNext = "";
  notifIndex = 0;
  notifScroll = 0;
  postingNoticeTimer;
  initialTopicId;
  async start() {
    this.running = true;
    const onData = (buf) => {
      void this.handleInput(buf);
    };
    const onSigInt = () => {
      this.stop();
    };
    this.screen.enter(() => {
      this.rebuildDetailLines();
      this.render();
    });
    process.stdin.on("data", onData);
    process.on("SIGINT", onSigInt);
    const exitPromise = new Promise((resolve) => {
      this.exitResolve = resolve;
    });
    this.render();
    void this.bootstrap();
    await exitPromise;
    process.stdin.off("data", onData);
    process.off("SIGINT", onSigInt);
    if (this.postingNoticeTimer) {
      clearInterval(this.postingNoticeTimer);
    }
    this.screen.leave();
  }
  stop() {
    if (!this.running) {
      return;
    }
    this.running = false;
    this.exitResolve?.();
  }
  setStatus(msg, isError = false) {
    this.statusMessage = msg;
    this.statusIsError = isError;
    this.render();
  }
  async bootstrap() {
    await this.refreshAuthSummary();
    await this.loadSiteBoards();
    if (this.initialTopicId) {
      await this.openTopic(this.initialTopicId);
    } else {
      await this.loadTopics(false);
    }
  }
  async refreshAuthSummary() {
    const session = await this.client.getSession();
    this.signedIn = Boolean(session);
    this.username = session?.user?.username || "";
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
        this.signedIn = await this.client.isSignedIn();
        if (!this.signedIn) {
          this.username = "";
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
  async loadSiteBoards() {
    try {
      const site = await this.client.getSite();
      this.rawForums = site.forums || [];
      this.boards = [
        { slug: "", name: "\u5168\u90E8\u7248\u5757", kind: "", description: "\u9996\u9875\u5168\u7AD9\u4E3B\u9898" },
        {
          slug: "",
          name: "\u4ECA\u65E5\u70ED\u8BAE",
          kind: "hot",
          description: "\u5F53\u5929\u56DE\u590D\u6700\u591A\u7684 30 \u4E2A\u4E3B\u9898"
        },
        ...this.rawForums.map((f) => ({
          slug: f.slug,
          name: f.name,
          kind: "",
          description: f.description || "",
          canPost: f.can_post,
          marketKind: f.market_kind
        }))
      ];
    } catch {
    }
  }
  async loadTopics(append) {
    if (this.busy) {
      return;
    }
    if (append && !this.topicsNext) {
      this.setStatus("\u5DF2\u7ECF\u662F\u6700\u540E\u4E00\u9875");
      return;
    }
    this.busy = true;
    this.setStatus(append ? "\u6B63\u5728\u52A0\u8F7D\u66F4\u591A\u8D34\u5B50\u2026" : "\u6B63\u5728\u52A0\u8F7D\u8D34\u5B50\u5217\u8868\u2026");
    try {
      const res = await this.client.listTopics({
        forum: this.currentBoard.slug || void 0,
        sort: this.currentBoard.kind === "hot" ? void 0 : this.currentSort,
        kind: this.currentBoard.kind || void 0,
        cursor: append ? this.topicsNext : void 0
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
      this.topicsNext = res.next || "";
      if (res.sort) {
        this.currentSort = res.sort;
      }
      this.setStatus(
        `\u5DF2\u52A0\u8F7D ${this.visibleTopics().length} \u4E2A\u4E3B\u9898${this.topicsNext ? "\uFF08\u6309 ] \u52A0\u8F7D\u66F4\u591A\uFF09" : ""}`
      );
    } catch (err) {
      this.setStatus(`\u52A0\u8F7D\u8D34\u5B50\u5931\u8D25\uFF1A${formatUserError(err)}`, true);
    } finally {
      this.busy = false;
      this.render();
    }
  }
  visibleTopics() {
    if (this.client.getConfig().hidePinnedTopics) {
      return this.topics.filter((t) => !t.pinned_here);
    }
    return this.topics;
  }
  async openTopic(topicId, opts) {
    if (this.busy) {
      return;
    }
    this.busy = true;
    this.setStatus(`\u6B63\u5728\u52A0\u8F7D\u4E3B\u9898 #${topicId}\u2026`);
    try {
      const detail = await this.client.getTopic(topicId, {
        layout: this.client.getConfig().topicLayout,
        replyId: opts?.replyId,
        replyNo: opts?.replyNo
      });
      const items = detail.layout === "flat" ? [...detail.replies ?? []] : [...detail.floors ?? []];
      this.topicState = {
        detail,
        items,
        nextCursor: detail.next || "",
        prevCursor: detail.prev || "",
        layout: detail.layout || "tree"
      };
      if (this.view === "topics" || this.view === "notifications") {
        this.returnViewFromDetail = this.view;
      }
      this.view = "detail";
      this.detailScroll = 0;
      this.activeFloorIdx = -1;
      this.rebuildDetailLines();
      const focusNo = detail.focus?.no ?? opts?.replyNo;
      if (focusNo !== void 0) {
        const idx = this.detailAnchors.findIndex((a) => a.floorNo === focusNo);
        if (idx >= 0) {
          this.activeFloorIdx = idx;
          const row = this.detailFloorRowMap.get(focusNo);
          if (row !== void 0) {
            this.detailScroll = Math.max(0, row - 2);
          }
        }
      }
      this.setStatus(
        `\u4E3B\u9898 #${detail.id} \xB7 ${detail.reply_count} \u56DE\u590D \xB7 \u6309 }/{ \u9009\u697C\u5C42\uFF0Cr \u56DE\u590D\uFF0C? \u5E2E\u52A9`
      );
    } catch (err) {
      this.setStatus(`\u52A0\u8F7D\u4E3B\u9898\u5931\u8D25\uFF1A${formatUserError(err)}`, true);
    } finally {
      this.busy = false;
      this.render();
    }
  }
  async loadMoreFloors() {
    if (this.busy || !this.topicState || !this.topicState.nextCursor) {
      this.setStatus("\u5DF2\u52A0\u8F7D\u5168\u90E8\u697C\u5C42");
      return;
    }
    this.busy = true;
    this.setStatus("\u6B63\u5728\u52A0\u8F7D\u66F4\u591A\u697C\u5C42\u2026");
    try {
      const page = await this.client.getTopic(this.topicState.detail.id, {
        layout: this.topicState.layout,
        order: this.topicState.detail.reply_order_desc ? "desc" : "asc",
        cursor: this.topicState.nextCursor
      });
      const incoming = page.layout === "flat" ? page.replies ?? [] : page.floors ?? [];
      const seen = new Set(this.topicState.items.map((i) => i.id));
      for (const item of incoming) {
        if (!seen.has(item.id)) {
          this.topicState.items.push(item);
          seen.add(item.id);
        }
      }
      this.topicState.nextCursor = page.next || "";
      this.topicState.detail.reply_count = page.reply_count;
      this.topicState.detail.floor_count = page.floor_count;
      this.rebuildDetailLines();
      this.setStatus(
        `\u5DF2\u52A0\u8F7D ${this.topicState.items.length}/${this.topicState.detail.floor_count} \u5C42`
      );
    } catch (err) {
      this.setStatus(`\u52A0\u8F7D\u66F4\u591A\u697C\u5C42\u5931\u8D25\uFF1A${formatUserError(err)}`, true);
    } finally {
      this.busy = false;
      this.render();
    }
  }
  async expandActiveFloorReplies() {
    if (this.busy || !this.topicState) {
      return;
    }
    const anchor = this.activeFloorIdx >= 0 ? this.detailAnchors[this.activeFloorIdx] : null;
    const rootNo = anchor ? anchor.rootNo : void 0;
    const targetFloor = rootNo !== void 0 ? this.topicState.items.find((f) => f.no === rootNo && f.box?.next) : this.topicState.items.find((f) => Boolean(f.box?.next));
    if (!targetFloor || !targetFloor.box || !targetFloor.box.next) {
      this.setStatus("\u5F53\u524D\u697C\u5C42\u6CA1\u6709\u66F4\u591A\u5F85\u5C55\u5F00\u7684\u697C\u4E2D\u697C\u56DE\u590D");
      return;
    }
    this.busy = true;
    this.setStatus(`\u6B63\u5728\u5C55\u5F00 #${targetFloor.no} \u697C\u66F4\u591A\u697C\u4E2D\u697C\u2026`);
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
      targetFloor.box.next = page.next || "";
      this.rebuildDetailLines();
      this.setStatus(
        `#${targetFloor.no} \u697C\u5DF2\u5C55\u5F00 ${targetFloor.box.replies.length}/${targetFloor.box.total} \u6761\u697C\u4E2D\u697C`
      );
    } catch (err) {
      this.setStatus(`\u5C55\u5F00\u697C\u4E2D\u697C\u5931\u8D25\uFF1A${formatUserError(err)}`, true);
    } finally {
      this.busy = false;
      this.render();
    }
  }
  rebuildDetailLines() {
    if (!this.topicState) {
      this.detailLines = [];
      this.detailAnchors = [];
      this.detailFloorRowMap.clear();
      return;
    }
    const model = buildTopicDocument(this.topicState, this.client.getBaseUrl());
    const maxCols = Math.max(30, this.screen.cols - 2);
    const rawLines = model.markdown.split("\n");
    const headerLineToFloor = /* @__PURE__ */ new Map();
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
      if (this.detailLines.length === 0 && line.trim() === "") {
        continue;
      }
      const floorNo = headerLineToFloor.get(i);
      const isRule = line.trim() === "---";
      const isHeader = line.startsWith("#");
      const isQuote = line.startsWith(">");
      if (floorNo !== void 0 && !this.detailFloorRowMap.has(floorNo)) {
        this.detailFloorRowMap.set(floorNo, this.detailLines.length);
      }
      if (isRule) {
        this.detailLines.push({
          text: "\u2500".repeat(Math.min(maxCols, 72)),
          isRule: true
        });
        continue;
      }
      const wrapped = wrapText(line, maxCols);
      for (let w = 0; w < wrapped.length; w++) {
        this.detailLines.push({
          text: wrapped[w],
          floorNo: w === 0 ? floorNo : void 0,
          isHeader,
          isQuote
        });
      }
    }
    while (this.detailLines.length > 0 && this.detailLines[this.detailLines.length - 1].text.trim() === "") {
      this.detailLines.pop();
    }
  }
  async loadNotifications(append) {
    if (!this.signedIn) {
      this.setStatus("\u8BF7\u5148\u6309 L \u6267\u884C OIDC \u767B\u5F55\u518D\u67E5\u770B\u901A\u77E5", true);
      return;
    }
    if (this.busy) {
      return;
    }
    if (append && !this.notificationsNext) {
      this.setStatus("\u6CA1\u6709\u66F4\u591A\u901A\u77E5");
      return;
    }
    this.busy = true;
    this.setStatus("\u6B63\u5728\u52A0\u8F7D\u901A\u77E5\u5217\u8868\u2026");
    try {
      const res = await this.client.listNotifications({
        cursor: append ? this.notificationsNext : void 0,
        limit: 30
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
      this.notificationsNext = res.next || "";
      this.view = "notifications";
      this.setStatus(
        `\u901A\u77E5\u5171 ${this.notifications.length} \u6761\uFF08\u672A\u8BFB ${this.unreadNotifications}\uFF09\xB7 \u6309 m \u5168\u90E8\u6807\u4E3A\u5DF2\u8BFB`
      );
    } catch (err) {
      this.setStatus(`\u52A0\u8F7D\u901A\u77E5\u5931\u8D25\uFF1A${formatUserError(err)}`, true);
    } finally {
      this.busy = false;
      this.render();
    }
  }
  async markAllNotificationsRead() {
    if (!this.signedIn || this.busy) {
      return;
    }
    this.busy = true;
    this.setStatus("\u6B63\u5728\u5C06\u5168\u90E8\u901A\u77E5\u6807\u4E3A\u5DF2\u8BFB\u2026");
    try {
      await this.client.markAllNotificationsRead();
      this.serverUnreadNotifications = 0;
      this.unreadNotifications = 0;
      this.notifications = this.notifications.map((n) => ({ ...n, read: true }));
      this.readTracker.clear();
      this.setStatus("\u5DF2\u5C06\u5168\u90E8\u901A\u77E5\u6807\u4E3A\u5DF2\u8BFB");
    } catch (err) {
      this.setStatus(`\u6807\u8BB0\u5DF2\u8BFB\u5931\u8D25\uFF1A${formatUserError(err)}`, true);
    } finally {
      this.busy = false;
      this.render();
    }
  }
  async handleLoginOrLogout() {
    if (this.signedIn) {
      this.busy = true;
      this.setStatus("\u6B63\u5728\u9000\u51FA OIDC \u767B\u5F55\u2026");
      try {
        await this.client.logout();
        this.signedIn = false;
        this.username = "";
        this.unreadNotifications = 0;
        await this.loadSiteBoards();
        this.setStatus("\u5DF2\u9000\u51FA\u767B\u5F55\uFF0C\u5F53\u524D\u4E3A\u8BBF\u5BA2\u6A21\u5F0F");
      } catch (err) {
        this.setStatus(`\u9000\u51FA\u5931\u8D25\uFF1A${formatUserError(err)}`, true);
      } finally {
        this.busy = false;
        this.render();
      }
      return;
    }
    const cfg = this.client.getConfig();
    if (!cfg.clientId) {
      this.modal = {
        kind: "input",
        title: "\u914D\u7F6E OIDC client_id",
        hint: `\u8BF7\u5728\u8BBA\u575B\u300C\u4E2A\u4EBA\u8BBE\u7F6E \u2192 \u5F00\u53D1\u8005\u5E94\u7528\u300D\u521B\u5EFA\u516C\u5F00\u5BA2\u6237\u7AEF\uFF08\u56DE\u8C03 ${cfg.redirectUri}\uFF09\uFF0C\u7C98\u8D34 client_id \u540E\u6309 Enter`,
        value: "",
        onSubmit: async (val) => {
          const trimmed = val.trim();
          if (!trimmed) {
            this.setStatus("client_id \u4E0D\u80FD\u4E3A\u7A7A", true);
            return;
          }
          const updated = saveSharedConfig({ clientId: trimmed });
          this.client.updateConfig(updated);
          this.modal = null;
          await this.runOidcLogin();
        }
      };
      this.render();
      return;
    }
    await this.runOidcLogin();
  }
  async runOidcLogin() {
    if (this.busy) {
      return;
    }
    this.busy = true;
    this.setStatus("\u5DF2\u6253\u5F00\u7CFB\u7EDF\u6D4F\u89C8\u5668\uFF0C\u8BF7\u5728\u6D4F\u89C8\u5668\u4E2D\u5B8C\u6210\u70E7\u997C\u8BBA\u575B OIDC \u6388\u6743\u2026");
    try {
      const session = await this.client.login((url) => openSystemBrowser(url), {
        onProgress: (msg) => this.setStatus(msg)
      });
      this.signedIn = true;
      this.username = session.user?.username || "\u4F1A\u5458";
      await this.refreshAuthSummary();
      await this.loadSiteBoards();
      this.setStatus(`OIDC \u767B\u5F55\u6210\u529F\uFF1A${this.username}`);
    } catch (err) {
      this.setStatus(`OIDC \u767B\u5F55\u5931\u8D25\uFF1A${formatUserError(err)}`, true);
    } finally {
      this.busy = false;
      this.render();
    }
  }
  openExternalEditor(initialText, headerComment) {
    const tmpFile = path4.join(
      os2.tmpdir(),
      `sbbbs-tui-${process.pid}-${Date.now()}.md`
    );
    const content = headerComment ? `${headerComment}

${initialText}` : initialText;
    fs4.writeFileSync(tmpFile, content, "utf8");
    this.screen.suspend();
    try {
      const envEditor = process.env.VISUAL || process.env.EDITOR;
      if (envEditor) {
        const parts = envEditor.trim().split(/\s+/);
        (0, import_node_child_process3.spawnSync)(parts[0], [...parts.slice(1), tmpFile], {
          stdio: "inherit",
          shell: process.platform === "win32"
        });
      } else if (process.platform === "win32") {
        const codeRes = (0, import_node_child_process3.spawnSync)("code.cmd", ["--wait", tmpFile], {
          stdio: "inherit",
          shell: true
        });
        if (codeRes.error || codeRes.status !== 0) {
          (0, import_node_child_process3.spawnSync)("notepad.exe", [tmpFile], { stdio: "inherit" });
        }
      } else {
        const res = (0, import_node_child_process3.spawnSync)("vi", [tmpFile], { stdio: "inherit" });
        if (res.error) {
          (0, import_node_child_process3.spawnSync)("nano", [tmpFile], { stdio: "inherit" });
        }
      }
      const edited = fs4.readFileSync(tmpFile, "utf8");
      const cleaned = edited.replace(/\r\n?/g, "\n").split("\n").filter((l) => !/^<!--[\s\S]*-->$/.test(l.trim())).join("\n").trim();
      return cleaned;
    } catch {
      return null;
    } finally {
      try {
        fs4.unlinkSync(tmpFile);
      } catch {
      }
      this.screen.resume();
      this.render();
    }
  }
  async runPostingNoticeModal() {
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
    return new Promise((resolve) => {
      this.modal = {
        kind: "postingNotice",
        notice,
        remaining: initialRemaining,
        resolve
      };
      this.render();
      if (this.postingNoticeTimer) {
        clearInterval(this.postingNoticeTimer);
      }
      this.postingNoticeTimer = setInterval(() => {
        if (this.modal?.kind !== "postingNotice") {
          if (this.postingNoticeTimer) {
            clearInterval(this.postingNoticeTimer);
            this.postingNoticeTimer = void 0;
          }
          return;
        }
        if (this.modal.remaining > 0) {
          this.modal.remaining -= 1;
          this.render();
        } else if (this.postingNoticeTimer) {
          clearInterval(this.postingNoticeTimer);
          this.postingNoticeTimer = void 0;
        }
      }, 1e3);
    });
  }
  async executeWriteWithNotice(action) {
    const key = generateIdempotencyKey();
    try {
      return await action(key);
    } catch (err) {
      if (err instanceof SbbbsApiError && err.isPostingNoticeRequired()) {
        const ok = await this.runPostingNoticeModal();
        if (!ok) {
          this.setStatus("\u5DF2\u53D6\u6D88\u9996\u6B21\u53D1\u8D34\u63D0\u793A\u786E\u8BA4");
          return null;
        }
        return await action(key);
      }
      throw err;
    }
  }
  showFullResultMessage(title, message) {
    const clean = message.trim() || title;
    this.setStatus(clean);
    if (clean.includes("\n") || stringWidth(clean) > Math.max(36, this.screen.cols - 24)) {
      this.modal = { kind: "notice", title, message: clean };
      this.render();
    }
  }
  openReplyModal() {
    if (!this.topicState) {
      return;
    }
    if (!this.signedIn) {
      this.setStatus("\u56DE\u590D\u8D34\u5B50\u8BF7\u5148\u6309 L \u6267\u884C OIDC \u767B\u5F55", true);
      return;
    }
    if (!this.topicState.detail.can_reply) {
      this.setStatus("\u5F53\u524D\u4E3B\u9898\u4E0D\u53EF\u56DE\u590D\uFF08\u53EF\u80FD\u5DF2\u5173\u95ED\u6216\u53D7\u9650\uFF09", true);
      return;
    }
    const activeFloor = this.activeFloorIdx >= 0 ? this.detailAnchors[this.activeFloorIdx] : null;
    const prefix = activeFloor ? formatFloorReplyPrefix(
      { uid: 0, username: activeFloor.authorName },
      activeFloor.floorNo
    ) : "";
    const topicId = this.topicState.detail.id;
    const title = activeFloor ? `\u56DE\u590D #${activeFloor.floorNo} ${activeFloor.authorName}` : `\u56DE\u590D\u4E3B\u9898 #${topicId}`;
    this.modal = {
      kind: "input",
      title,
      hint: "Enter \u6362\u884C \xB7 Ctrl+Enter (\u6216 Ctrl+S) \u53D1\u5E03\u56DE\u590D \xB7 Ctrl+E \u5916\u90E8\u7F16\u8F91\u5668 \xB7 Esc \u53D6\u6D88",
      value: prefix,
      multiline: true,
      allowEditor: true,
      editorHeader: `<!-- ${title}\uFF08\u4FDD\u5B58\u5E76\u5173\u95ED\u7F16\u8F91\u5668\u5373\u53EF\u8FD4\u56DE\u63D0\u4EA4\uFF09 -->`,
      onSubmit: async (text) => {
        const body = text.trim();
        if (!body) {
          this.setStatus("\u56DE\u590D\u5185\u5BB9\u4E0D\u80FD\u4E3A\u7A7A", true);
          return;
        }
        this.modal = null;
        this.busy = true;
        this.setStatus("\u6B63\u5728\u53D1\u9001\u56DE\u590D\u2026");
        try {
          const res = await this.executeWriteWithNotice(
            (k) => this.client.createReply(topicId, body, k)
          );
          if (!res) {
            return;
          }
          if (!res.held && res.reply && this.topicState) {
            this.topicState.detail.reply_count += 1;
            if (this.topicState.layout === "tree" && res.root_no > 0) {
              const root = this.topicState.items.find(
                (f) => f.no === res.root_no
              );
              if (root) {
                root.box = root.box ?? {
                  replies: [],
                  total: 0,
                  next: "",
                  prev: ""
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
            `\u56DE\u590D\u6210\u529F\uFF08#${res.no}\uFF09`,
            res.message || `\u56DE\u590D\u6210\u529F\uFF08#${res.no}\uFF09`
          );
        } catch (err) {
          this.setStatus(`\u56DE\u590D\u5931\u8D25\uFF1A${formatUserError(err)}`, true);
        } finally {
          this.busy = false;
          this.render();
        }
      }
    };
    this.render();
  }
  openNewTopicFlow() {
    if (!this.signedIn) {
      this.setStatus("\u53D1\u5E03\u65B0\u8D34\u8BF7\u5148\u6309 L \u6267\u884C OIDC \u767B\u5F55", true);
      return;
    }
    const postable = this.rawForums.filter((f) => f.can_post && !f.market_kind);
    if (postable.length === 0) {
      this.setStatus("\u6682\u65E0\u53EF\u53D1\u8D34\u7684\u666E\u901A\u7248\u5757\uFF08\u4EA4\u6613/\u62FC\u8F66\u533A\u8BF7\u5230\u7F51\u9875\u7AEF\u53D1\u5E03\uFF09", true);
      return;
    }
    this.modal = {
      kind: "newTopicBoard",
      boards: postable,
      selectedIndex: 0
    };
    this.render();
  }
  startNewTopicTitleInput(forum) {
    this.modal = {
      kind: "input",
      title: `\u53D1\u5E03\u65B0\u8D34\u5230\u300C${forum.name}\u300D \xB7 \u7B2C 1/2 \u6B65\uFF1A\u6807\u9898`,
      hint: "\u8F93\u5165\u6807\u9898\u540E\u6309 Enter \u8FDB\u5165\u6B63\u6587\u7F16\u5199\uFF0CEsc \u53D6\u6D88",
      value: "",
      onSubmit: async (titleRaw) => {
        const title = titleRaw.trim();
        if (!title) {
          this.setStatus("\u6807\u9898\u4E0D\u80FD\u4E3A\u7A7A", true);
          return;
        }
        this.modal = {
          kind: "input",
          title: `\u53D1\u5E03\u65B0\u8D34\u5230\u300C${forum.name}\u300D \xB7 \u7B2C 2/2 \u6B65\uFF1A\u6B63\u6587`,
          hint: "Enter \u6362\u884C \xB7 Ctrl+Enter (\u6216 Ctrl+S) \u53D1\u5E03\u65B0\u8D34 \xB7 Ctrl+E \u5916\u90E8\u7F16\u8F91\u5668 \xB7 Esc \u53D6\u6D88",
          value: "",
          multiline: true,
          allowEditor: true,
          editorHeader: `<!-- \u53D1\u5E03\u65B0\u8D34\u5230\u300C${forum.name}\u300D| \u6807\u9898\uFF1A${title}\uFF08\u4FDD\u5B58\u5173\u95ED\u5373\u53D1\u5E03\uFF09 -->`,
          onSubmit: async (bodyRaw) => {
            const body = bodyRaw.trim();
            if (!body) {
              this.setStatus("\u6B63\u6587\u4E0D\u80FD\u4E3A\u7A7A", true);
              return;
            }
            this.modal = null;
            this.busy = true;
            this.setStatus(`\u6B63\u5728\u53D1\u5E03\u65B0\u8D34\u5230\u300C${forum.name}\u300D\u2026`);
            try {
              const res = await this.executeWriteWithNotice(
                (k) => this.client.createTopic({
                  forum: forum.slug,
                  title,
                  body,
                  idempotencyKey: k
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
              this.showFullResultMessage("\u53D1\u8D34\u6210\u529F", res.message || "\u53D1\u8D34\u6210\u529F");
              return;
            } catch (err) {
              this.setStatus(`\u53D1\u8D34\u5931\u8D25\uFF1A${formatUserError(err)}`, true);
            } finally {
              this.busy = false;
              this.render();
            }
          }
        };
        this.render();
      }
    };
    this.render();
  }
  async handleInput(buf) {
    const events = parseInputChunk(buf);
    for (const ev of events) {
      if (!this.running) {
        return;
      }
      if (ev.ctrl && ev.name === "c") {
        this.stop();
        return;
      }
      await this.dispatchKey(ev);
    }
  }
  async dispatchKey(ev) {
    if (this.modal) {
      await this.handleModalKey(ev);
      return;
    }
    if (this.pendingG) {
      this.pendingG = false;
      if (!ev.ctrl && ev.name === "g") {
        this.jumpTop();
        this.render();
        return;
      }
    }
    if (!ev.ctrl && ev.name === "?") {
      this.modal = { kind: "help" };
      this.render();
      return;
    }
    if (!ev.ctrl && ev.name === "Q") {
      this.stop();
      return;
    }
    if (this.view === "topics") {
      await this.handleTopicsKey(ev);
    } else if (this.view === "detail") {
      await this.handleDetailKey(ev);
    } else if (this.view === "notifications") {
      await this.handleNotificationsKey(ev);
    } else if (this.view === "boards") {
      await this.handleBoardsKey(ev);
    }
  }
  async handleModalKey(ev) {
    if (!this.modal) {
      return;
    }
    if (this.modal.kind === "help" || this.modal.kind === "notice") {
      if (ev.name === "escape" || ev.name === "q" || ev.name === "?" || ev.name === "enter" || ev.name === " ") {
        this.modal = null;
        this.render();
      }
      return;
    }
    if (this.modal.kind === "postingNotice") {
      if (ev.name === "escape" || ev.name === "q") {
        const resolve = this.modal.resolve;
        this.modal = null;
        if (this.postingNoticeTimer) {
          clearInterval(this.postingNoticeTimer);
          this.postingNoticeTimer = void 0;
        }
        resolve(false);
        this.render();
        return;
      }
      if (ev.name === "enter" && this.modal.remaining <= 0) {
        const resolve = this.modal.resolve;
        try {
          await this.client.acknowledgePostingNotice();
          this.modal = null;
          resolve(true);
        } catch (err) {
          if (err instanceof SbbbsApiError && err.isTooSoon()) {
            const rem = err.remaining ?? err.retryAfter ?? 2;
            if (this.modal?.kind === "postingNotice") {
              this.modal.remaining = rem;
            }
            this.setStatus(`\u8FD8\u9700\u7B49\u5F85 ${rem} \u79D2`, true);
          } else {
            this.modal = null;
            this.setStatus(`\u786E\u8BA4\u53D1\u8D34\u63D0\u793A\u5931\u8D25\uFF1A${formatUserError(err)}`, true);
            resolve(false);
          }
        }
        this.render();
      }
      return;
    }
    if (this.modal.kind === "newTopicBoard") {
      const pageRows = Math.max(1, this.screen.rows - 6);
      const half = Math.max(1, Math.floor(pageRows / 2));
      if (ev.name === "escape" || ev.name === "q" || ev.name === "h" || ev.name === "left") {
        this.modal = null;
        this.render();
        return;
      }
      if (ev.name === "j" || ev.name === "down") {
        this.modal.selectedIndex = Math.min(
          this.modal.boards.length - 1,
          this.modal.selectedIndex + 1
        );
        this.render();
        return;
      }
      if (ev.name === "k" || ev.name === "up") {
        this.modal.selectedIndex = Math.max(0, this.modal.selectedIndex - 1);
        this.render();
        return;
      }
      if (ev.name === "pagedown" || ev.ctrl && ev.name === "f" || ev.name === " ") {
        this.modal.selectedIndex = Math.min(
          this.modal.boards.length - 1,
          this.modal.selectedIndex + pageRows
        );
        this.render();
        return;
      }
      if (ev.name === "pageup" || ev.ctrl && ev.name === "b") {
        this.modal.selectedIndex = Math.max(
          0,
          this.modal.selectedIndex - pageRows
        );
        this.render();
        return;
      }
      if (ev.ctrl && ev.name === "d") {
        this.modal.selectedIndex = Math.min(
          this.modal.boards.length - 1,
          this.modal.selectedIndex + half
        );
        this.render();
        return;
      }
      if (ev.ctrl && ev.name === "u") {
        this.modal.selectedIndex = Math.max(0, this.modal.selectedIndex - half);
        this.render();
        return;
      }
      if (ev.name === "home") {
        this.modal.selectedIndex = 0;
        this.render();
        return;
      }
      if (ev.name === "G" || ev.name === "end") {
        this.modal.selectedIndex = Math.max(0, this.modal.boards.length - 1);
        this.render();
        return;
      }
      if (ev.name === "enter" || ev.name === "l" || ev.name === "right") {
        const forum = this.modal.boards[this.modal.selectedIndex];
        if (forum) {
          this.startNewTopicTitleInput(forum);
        }
      }
      return;
    }
    if (this.modal.kind === "input") {
      if (ev.name === "escape") {
        this.modal = null;
        this.setStatus("\u5DF2\u53D6\u6D88\u8F93\u5165");
        return;
      }
      if (ev.ctrl && ev.name === "e" && this.modal.allowEditor) {
        const edited = this.openExternalEditor(
          this.modal.value,
          this.modal.editorHeader || ""
        );
        if (edited !== null && edited.length > 0) {
          const submit = this.modal.onSubmit;
          await submit(edited);
        }
        return;
      }
      if (this.modal.multiline) {
        if (ev.name === "enter" && ev.ctrl || ev.ctrl && ev.name === "s") {
          const val = this.modal.value;
          const submit = this.modal.onSubmit;
          await submit(val);
          return;
        }
        if (ev.name === "enter" && !ev.ctrl) {
          this.modal.value += "\n";
          this.render();
          return;
        }
      } else {
        if (ev.name === "enter" || ev.ctrl && ev.name === "s") {
          const val = this.modal.value;
          const submit = this.modal.onSubmit;
          await submit(val);
          return;
        }
      }
      if (ev.name === "backspace") {
        const chars = Array.from(this.modal.value);
        chars.pop();
        this.modal.value = chars.join("");
        this.render();
        return;
      }
      if (ev.ctrl && ev.name === "u") {
        this.modal.value = "";
        this.render();
        return;
      }
      if (!ev.ctrl && ev.char) {
        this.modal.value += ev.char;
        this.render();
      }
    }
  }
  jumpTop() {
    if (this.view === "topics") {
      this.topicIndex = 0;
      this.topicScroll = 0;
    } else if (this.view === "detail") {
      this.detailScroll = 0;
      this.activeFloorIdx = -1;
    } else if (this.view === "notifications") {
      this.notifIndex = 0;
      this.notifScroll = 0;
    } else if (this.view === "boards") {
      this.boardIndex = 0;
    }
  }
  async handleTopicsKey(ev) {
    const list = this.visibleTopics();
    const listRows = Math.max(1, this.screen.rows - 4);
    const half = Math.max(1, Math.floor(listRows / 2));
    if (ev.name === "q") {
      this.stop();
      return;
    }
    if (ev.name === "j" || ev.name === "down") {
      this.topicIndex = Math.min(Math.max(0, list.length - 1), this.topicIndex + 1);
      this.ensureTopicScroll(listRows);
      this.render();
      return;
    }
    if (ev.name === "k" || ev.name === "up") {
      this.topicIndex = Math.max(0, this.topicIndex - 1);
      this.ensureTopicScroll(listRows);
      this.render();
      return;
    }
    if (ev.name === "pagedown" || ev.ctrl && ev.name === "f" || ev.name === " ") {
      this.topicIndex = Math.min(
        Math.max(0, list.length - 1),
        this.topicIndex + listRows
      );
      this.ensureTopicScroll(listRows);
      this.render();
      return;
    }
    if (ev.name === "pageup" || ev.ctrl && ev.name === "b") {
      this.topicIndex = Math.max(0, this.topicIndex - listRows);
      this.ensureTopicScroll(listRows);
      this.render();
      return;
    }
    if (ev.ctrl && ev.name === "d") {
      this.topicIndex = Math.min(Math.max(0, list.length - 1), this.topicIndex + half);
      this.ensureTopicScroll(listRows);
      this.render();
      return;
    }
    if (ev.ctrl && ev.name === "u") {
      this.topicIndex = Math.max(0, this.topicIndex - half);
      this.ensureTopicScroll(listRows);
      this.render();
      return;
    }
    if (ev.name === "g") {
      this.pendingG = true;
      return;
    }
    if (ev.name === "home") {
      this.jumpTop();
      this.render();
      return;
    }
    if (ev.name === "G" || ev.name === "end") {
      this.topicIndex = Math.max(0, list.length - 1);
      this.ensureTopicScroll(listRows);
      this.render();
      return;
    }
    if (ev.name === "enter" || ev.name === "l" || ev.name === "right") {
      const topic = list[this.topicIndex];
      if (topic) {
        await this.openTopic(topic.id);
      }
      return;
    }
    if (ev.name === "]") {
      await this.loadTopics(true);
      return;
    }
    if (ev.name === "R") {
      await this.refreshAuthSummary();
      await this.loadTopics(false);
      return;
    }
    if (ev.name === "b") {
      this.boardIndex = Math.max(
        0,
        this.boards.findIndex(
          (b) => b.slug === this.currentBoard.slug && b.kind === this.currentBoard.kind
        )
      );
      this.view = "boards";
      this.render();
      return;
    }
    if (ev.name === "s") {
      this.currentBoard = this.currentBoard.kind === "hot" ? this.boards[0] : this.currentBoard;
      this.currentSort = this.currentSort === "comment" ? "post" : "comment";
      await this.loadTopics(false);
      return;
    }
    if (ev.name === "n") {
      this.openNewTopicFlow();
      return;
    }
    if (ev.name === "N") {
      await this.loadNotifications(false);
      return;
    }
    if (ev.name === "L") {
      await this.handleLoginOrLogout();
      return;
    }
    if (ev.name === "o") {
      const topic = list[this.topicIndex];
      if (topic) {
        const url = this.client.resolveWebUrl(topic.url || `/t/${topic.id}/`);
        await openSystemBrowser(url).catch(
          (e) => this.setStatus(`\u6253\u5F00\u6D4F\u89C8\u5668\u5931\u8D25\uFF1A${formatUserError(e)}`, true)
        );
        this.setStatus(`\u5DF2\u5728\u6D4F\u89C8\u5668\u6253\u5F00\uFF1A${url}`);
      }
    }
  }
  async handleBoardsKey(ev) {
    const pageRows = Math.max(1, this.screen.rows - 4);
    const half = Math.max(1, Math.floor(pageRows / 2));
    if (ev.name === "escape" || ev.name === "q" || ev.name === "h" || ev.name === "left") {
      this.view = "topics";
      this.render();
      return;
    }
    if (ev.name === "j" || ev.name === "down") {
      this.boardIndex = Math.min(this.boards.length - 1, this.boardIndex + 1);
      this.render();
      return;
    }
    if (ev.name === "k" || ev.name === "up") {
      this.boardIndex = Math.max(0, this.boardIndex - 1);
      this.render();
      return;
    }
    if (ev.name === "pagedown" || ev.ctrl && ev.name === "f" || ev.name === " ") {
      this.boardIndex = Math.min(this.boards.length - 1, this.boardIndex + pageRows);
      this.render();
      return;
    }
    if (ev.name === "pageup" || ev.ctrl && ev.name === "b") {
      this.boardIndex = Math.max(0, this.boardIndex - pageRows);
      this.render();
      return;
    }
    if (ev.ctrl && ev.name === "d") {
      this.boardIndex = Math.min(this.boards.length - 1, this.boardIndex + half);
      this.render();
      return;
    }
    if (ev.ctrl && ev.name === "u") {
      this.boardIndex = Math.max(0, this.boardIndex - half);
      this.render();
      return;
    }
    if (ev.name === "g") {
      this.pendingG = true;
      return;
    }
    if (ev.name === "home") {
      this.boardIndex = 0;
      this.render();
      return;
    }
    if (ev.name === "G" || ev.name === "end") {
      this.boardIndex = Math.max(0, this.boards.length - 1);
      this.render();
      return;
    }
    if (ev.name === "enter" || ev.name === "l" || ev.name === "right") {
      const picked = this.boards[this.boardIndex];
      if (picked) {
        this.currentBoard = picked;
        this.view = "topics";
        await this.loadTopics(false);
      }
    }
  }
  async handleDetailKey(ev) {
    const bodyRows = Math.max(1, this.screen.rows - 4);
    const maxScroll = Math.max(0, this.detailLines.length - bodyRows);
    const half = Math.max(1, Math.floor(bodyRows / 2));
    if (ev.name === "q" || ev.name === "h" || ev.name === "left" || ev.name === "escape") {
      this.view = this.returnViewFromDetail;
      this.render();
      return;
    }
    if (ev.name === "j" || ev.name === "down") {
      this.detailScroll = Math.min(maxScroll, this.detailScroll + 1);
      this.render();
      return;
    }
    if (ev.name === "k" || ev.name === "up") {
      this.detailScroll = Math.max(0, this.detailScroll - 1);
      this.render();
      return;
    }
    if (ev.name === "pagedown" || ev.ctrl && ev.name === "f" || ev.name === " ") {
      this.detailScroll = Math.min(maxScroll, this.detailScroll + bodyRows);
      this.render();
      return;
    }
    if (ev.name === "pageup" || ev.ctrl && ev.name === "b") {
      this.detailScroll = Math.max(0, this.detailScroll - bodyRows);
      this.render();
      return;
    }
    if (ev.ctrl && ev.name === "d") {
      this.detailScroll = Math.min(maxScroll, this.detailScroll + half);
      this.render();
      return;
    }
    if (ev.ctrl && ev.name === "u") {
      this.detailScroll = Math.max(0, this.detailScroll - half);
      this.render();
      return;
    }
    if (ev.name === "g") {
      this.pendingG = true;
      return;
    }
    if (ev.name === "home") {
      this.jumpTop();
      this.render();
      return;
    }
    if (ev.name === "G" || ev.name === "end") {
      this.detailScroll = maxScroll;
      this.render();
      return;
    }
    if (ev.name === "}" || ev.name === "tab" && !ev.shift) {
      if (this.detailAnchors.length > 0) {
        this.activeFloorIdx = Math.min(
          this.detailAnchors.length - 1,
          this.activeFloorIdx + 1
        );
        const anchor = this.detailAnchors[this.activeFloorIdx];
        const row = this.detailFloorRowMap.get(anchor.floorNo);
        if (row !== void 0) {
          this.detailScroll = Math.min(maxScroll, Math.max(0, row - 2));
        }
        this.setStatus(
          `\u9009\u4E2D\u56DE\u590D\u76EE\u6807\uFF1A#${anchor.floorNo} ${anchor.authorName}\uFF08\u6309 r \u56DE\u590D\u8BE5\u697C\uFF0C0 \u6062\u590D\u56DE\u590D\u4E3B\u8D34\uFF09`
        );
      }
      return;
    }
    if (ev.name === "{" || ev.name === "tab" && ev.shift) {
      if (this.activeFloorIdx > 0) {
        this.activeFloorIdx -= 1;
        const anchor = this.detailAnchors[this.activeFloorIdx];
        const row = this.detailFloorRowMap.get(anchor.floorNo);
        if (row !== void 0) {
          this.detailScroll = Math.min(maxScroll, Math.max(0, row - 2));
        }
        this.setStatus(
          `\u9009\u4E2D\u56DE\u590D\u76EE\u6807\uFF1A#${anchor.floorNo} ${anchor.authorName}\uFF08\u6309 r \u56DE\u590D\u8BE5\u697C\uFF0C0 \u6062\u590D\u56DE\u590D\u4E3B\u8D34\uFF09`
        );
      } else {
        this.activeFloorIdx = -1;
        this.detailScroll = 0;
        this.setStatus("\u56DE\u590D\u76EE\u6807\uFF1A\u4E3B\u8D34");
      }
      return;
    }
    if (ev.name === "0") {
      this.activeFloorIdx = -1;
      this.setStatus("\u56DE\u590D\u76EE\u6807\u5DF2\u91CD\u7F6E\u4E3A\u4E3B\u8D34");
      return;
    }
    if (ev.name === "r") {
      this.openReplyModal();
      return;
    }
    if (ev.name === "e") {
      await this.expandActiveFloorReplies();
      return;
    }
    if (ev.name === "]") {
      await this.loadMoreFloors();
      return;
    }
    if (ev.name === "R" && this.topicState) {
      await this.openTopic(this.topicState.detail.id);
      return;
    }
    if (ev.name === "b") {
      this.boardIndex = Math.max(
        0,
        this.boards.findIndex(
          (b) => b.slug === this.currentBoard.slug && b.kind === this.currentBoard.kind
        )
      );
      this.view = "boards";
      this.render();
      return;
    }
    if (ev.name === "n") {
      this.openNewTopicFlow();
      return;
    }
    if (ev.name === "N") {
      await this.loadNotifications(false);
      return;
    }
    if (ev.name === "L") {
      await this.handleLoginOrLogout();
      return;
    }
    if (ev.name === "o" && this.topicState) {
      const url = this.client.resolveWebUrl(
        this.topicState.detail.url || `/t/${this.topicState.detail.id}/`
      );
      await openSystemBrowser(url).catch(
        (e) => this.setStatus(`\u6253\u5F00\u6D4F\u89C8\u5668\u5931\u8D25\uFF1A${formatUserError(e)}`, true)
      );
      this.setStatus(`\u5DF2\u5728\u6D4F\u89C8\u5668\u6253\u5F00\uFF1A${url}`);
    }
  }
  async handleNotificationsKey(ev) {
    const listRows = Math.max(1, this.screen.rows - 4);
    const half = Math.max(1, Math.floor(listRows / 2));
    if (ev.name === "q" || ev.name === "h" || ev.name === "left" || ev.name === "escape") {
      this.view = "topics";
      this.render();
      return;
    }
    if (ev.name === "j" || ev.name === "down") {
      this.notifIndex = Math.min(
        Math.max(0, this.notifications.length - 1),
        this.notifIndex + 1
      );
      this.ensureNotifScroll(listRows);
      this.render();
      return;
    }
    if (ev.name === "k" || ev.name === "up") {
      this.notifIndex = Math.max(0, this.notifIndex - 1);
      this.ensureNotifScroll(listRows);
      this.render();
      return;
    }
    if (ev.name === "pagedown" || ev.ctrl && ev.name === "f" || ev.name === " ") {
      this.notifIndex = Math.min(
        Math.max(0, this.notifications.length - 1),
        this.notifIndex + listRows
      );
      this.ensureNotifScroll(listRows);
      this.render();
      return;
    }
    if (ev.name === "pageup" || ev.ctrl && ev.name === "b") {
      this.notifIndex = Math.max(0, this.notifIndex - listRows);
      this.ensureNotifScroll(listRows);
      this.render();
      return;
    }
    if (ev.ctrl && ev.name === "d") {
      this.notifIndex = Math.min(
        Math.max(0, this.notifications.length - 1),
        this.notifIndex + half
      );
      this.ensureNotifScroll(listRows);
      this.render();
      return;
    }
    if (ev.ctrl && ev.name === "u") {
      this.notifIndex = Math.max(0, this.notifIndex - half);
      this.ensureNotifScroll(listRows);
      this.render();
      return;
    }
    if (ev.name === "g") {
      this.pendingG = true;
      return;
    }
    if (ev.name === "home") {
      this.jumpTop();
      this.render();
      return;
    }
    if (ev.name === "G" || ev.name === "end") {
      this.notifIndex = Math.max(0, this.notifications.length - 1);
      this.ensureNotifScroll(listRows);
      this.render();
      return;
    }
    if (ev.name === "enter" || ev.name === "l" || ev.name === "right") {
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
          void this.client.markAllNotificationsRead().then(() => {
            this.serverUnreadNotifications = 0;
            this.notifications = this.notifications.map((item) => ({
              ...item,
              read: true
            }));
            this.readTracker.clear();
            this.render();
          }).catch(() => void 0);
        }
        this.render();
      }
      if (n.topic?.id) {
        await this.openTopic(n.topic.id, {
          replyId: n.topic.reply_id ?? void 0,
          replyNo: n.topic.reply_no ?? void 0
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
    if (ev.name === "m") {
      await this.markAllNotificationsRead();
      return;
    }
    if (ev.name === "]") {
      await this.loadNotifications(true);
      return;
    }
    if (ev.name === "R") {
      await this.loadNotifications(false);
      return;
    }
    if (ev.name === "b") {
      this.boardIndex = Math.max(
        0,
        this.boards.findIndex(
          (b) => b.slug === this.currentBoard.slug && b.kind === this.currentBoard.kind
        )
      );
      this.view = "boards";
      this.render();
      return;
    }
    if (ev.name === "n") {
      this.openNewTopicFlow();
      return;
    }
    if (ev.name === "L") {
      await this.handleLoginOrLogout();
      return;
    }
    if (ev.name === "o") {
      const n = this.notifications[this.notifIndex];
      if (n?.topic?.id) {
        const url = this.client.resolveWebUrl(
          n.topic.url || `/t/${n.topic.id}/`
        );
        await openSystemBrowser(url).catch(
          (e) => this.setStatus(`\u6253\u5F00\u6D4F\u89C8\u5668\u5931\u8D25\uFF1A${formatUserError(e)}`, true)
        );
        this.setStatus(`\u5DF2\u5728\u6D4F\u89C8\u5668\u6253\u5F00\uFF1A${url}`);
      }
    }
  }
  ensureTopicScroll(visibleRows) {
    if (this.topicIndex < this.topicScroll) {
      this.topicScroll = this.topicIndex;
    } else if (this.topicIndex >= this.topicScroll + visibleRows) {
      this.topicScroll = this.topicIndex - visibleRows + 1;
    }
  }
  ensureNotifScroll(visibleRows) {
    if (this.notifIndex < this.notifScroll) {
      this.notifScroll = this.notifIndex;
    } else if (this.notifIndex >= this.notifScroll + visibleRows) {
      this.notifScroll = this.notifIndex - visibleRows + 1;
    }
  }
  render() {
    if (!this.running) {
      return;
    }
    const cols = this.screen.cols;
    const rows = this.screen.rows;
    const lines = [];
    const userPart = this.signedIn ? `@${this.username || "\u5DF2\u767B\u5F55"}${this.unreadNotifications > 0 ? ` [\u672A\u8BFB:${this.unreadNotifications}]` : ""}` : "\u8BBF\u5BA2\u6A21\u5F0F (\u6309 L \u767B\u5F55)";
    let leftTitle = "\u70E7\u997C\u8BBA\u575B TUI";
    if (this.view === "topics") {
      const sortLabel = this.currentBoard.kind === "hot" ? "\u70ED\u8BAE" : this.currentSort === "post" ? "\u6700\u65B0\u53D1\u5E03" : "\u6700\u65B0\u56DE\u590D";
      leftTitle = `\u70E7\u997C\u8BBA\u575B \xB7 ${this.currentBoard.name} (${sortLabel})`;
    } else if (this.view === "detail" && this.topicState) {
      leftTitle = `\u4E3B\u9898 #${this.topicState.detail.id} \xB7 ${this.topicState.detail.title}`;
    } else if (this.view === "notifications") {
      leftTitle = `\u70E7\u997C\u8BBA\u575B \xB7 \u901A\u77E5\u63D0\u9192\uFF08\u672A\u8BFB ${this.unreadNotifications}\uFF09`;
    } else if (this.view === "boards") {
      leftTitle = "\u70E7\u997C\u8BBA\u575B \xB7 \u9009\u62E9\u7248\u5757";
    }
    lines.push(this.screen.bar(leftTitle, userPart, ANSI.inverse));
    const bodyHeight = Math.max(1, rows - 3);
    if (this.modal) {
      const modalRender = this.renderModalLines(cols, bodyHeight);
      lines.push(...modalRender.lines);
      lines.push(this.renderStatusBar(cols));
      lines.push(this.renderHintsBar(cols));
      this.screen.render(lines, modalRender.cursor);
      return;
    }
    if (this.view === "topics") {
      lines.push(...this.renderTopicsBody(cols, bodyHeight));
    } else if (this.view === "boards") {
      lines.push(...this.renderBoardsBody(cols, bodyHeight));
    } else if (this.view === "detail") {
      lines.push(...this.renderDetailBody(cols, bodyHeight));
    } else if (this.view === "notifications") {
      lines.push(...this.renderNotificationsBody(cols, bodyHeight));
    }
    lines.push(this.renderStatusBar(cols));
    lines.push(this.renderHintsBar(cols));
    this.screen.render(lines);
  }
  renderTopicsBody(cols, height) {
    const out = [];
    const list = this.visibleTopics();
    if (list.length === 0) {
      out.push(
        style(
          ` ${this.busy ? "\u6B63\u5728\u52A0\u8F7D\u8D34\u5B50\u5217\u8868\u2026" : "\u6682\u65E0\u8D34\u5B50\uFF0C\u6309 R \u5237\u65B0\u6216\u6309 b \u5207\u6362\u7248\u5757"}`,
          ANSI.fgGray
        )
      );
      while (out.length < height) out.push("");
      return out;
    }
    this.ensureTopicScroll(height);
    for (let r = 0; r < height; r++) {
      const idx = this.topicScroll + r;
      const t = list[idx];
      if (!t) {
        out.push("");
        continue;
      }
      const selected = idx === this.topicIndex;
      const badges = formatTopicBadges(t);
      const badgeStr = badges.length > 0 ? `[${badges.join("][")}] ` : "";
      const meta = `${!this.currentBoard.slug ? `${t.forum.name} \xB7 ` : ""}${formatAuthorName(
        t.author
      )} \xB7 ${t.reply_count}\u56DE \xB7 ${formatRelativeTime(
        t.last_reply_at || t.created_at
      )}`;
      const metaTrunc = truncateWidth(meta, Math.min(36, Math.floor(cols * 0.4)));
      const metaW = stringWidth(metaTrunc);
      const titleBudget = Math.max(10, cols - metaW - 4);
      const titleStr = truncateWidth(`${badgeStr}${t.title}`, titleBudget);
      const prefix = selected ? "\u25B8 " : "  ";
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
  renderBoardsBody(cols, height) {
    const out = [];
    const scroll = Math.max(0, this.boardIndex - Math.floor(height / 2));
    for (let r = 0; r < height; r++) {
      const idx = scroll + r;
      const b = this.boards[idx];
      if (!b) {
        out.push("");
        continue;
      }
      const selected = idx === this.boardIndex;
      const marker = b.slug === this.currentBoard.slug && b.kind === this.currentBoard.kind ? "\u25CF " : "  ";
      const slugPart = b.slug ? `/${b.slug}` : b.kind || "all";
      const desc = b.description ? ` \u2014 ${b.description}` : "";
      const text = truncateWidth(
        `${selected ? "\u25B8 " : "  "}${marker}${b.name} (${slugPart})${desc}`,
        cols
      );
      out.push(
        selected ? style(padEndWidth(text, cols), ANSI.inverse) : text
      );
    }
    return out;
  }
  renderDetailBody(cols, height) {
    const out = [];
    if (!this.topicState) {
      out.push(style(" \u5C1A\u672A\u52A0\u8F7D\u4E3B\u9898", ANSI.fgGray));
      while (out.length < height) out.push("");
      return out;
    }
    const activeFloorNo = this.activeFloorIdx >= 0 ? this.detailAnchors[this.activeFloorIdx]?.floorNo : void 0;
    for (let r = 0; r < height; r++) {
      const lineIdx = this.detailScroll + r;
      const item = this.detailLines[lineIdx];
      if (!item) {
        out.push("");
        continue;
      }
      const isActiveFloor = activeFloorNo !== void 0 && item.floorNo === activeFloorNo;
      const prefix = isActiveFloor ? "\u25B8 " : "  ";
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
  renderNotificationsBody(cols, height) {
    const out = [];
    if (this.notifications.length === 0) {
      out.push(style(" \u6682\u65E0\u901A\u77E5", ANSI.fgGray));
      while (out.length < height) out.push("");
      return out;
    }
    this.ensureNotifScroll(height);
    for (let r = 0; r < height; r++) {
      const idx = this.notifScroll + r;
      const n = this.notifications[idx];
      if (!n) {
        out.push("");
        continue;
      }
      const selected = idx === this.notifIndex;
      const isRead = this.readTracker.isRead(n);
      const dot = isRead ? "  " : "\u25CF ";
      const sender = n.sender ? `${formatAuthorName(n.sender)} ` : "";
      const floor = n.topic?.reply_no ? `#${n.topic.reply_no} ` : "";
      const title = n.topic?.title || htmlToPlainText(n.content_html || n.content, this.client.getBaseUrl());
      const when = formatRelativeTime(n.created_at);
      const line = truncateWidth(
        `${selected ? "\u25B8" : " "} ${dot}[${n.kind_label || n.kind}] ${sender}${floor}${title} \xB7 ${when}`,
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
  renderModalLines(cols, height) {
    const out = [];
    let cursor;
    if (this.modal?.kind === "notice") {
      out.push(style(` ${this.modal.title}`, ANSI.bold, ANSI.fgGreen));
      out.push("");
      const wrapped = wrapText(this.modal.message, Math.max(20, cols - 4));
      for (const l of wrapped) {
        if (out.length < height - 2) {
          out.push(`  ${l}`);
        }
      }
      out.push("");
      out.push(style(" \u6309 Enter / Esc / \u7A7A\u683C\u5173\u95ED\u63D0\u793A", ANSI.fgGray));
      while (out.length < height) out.push("");
      return { lines: out };
    }
    if (this.modal?.kind === "help") {
      const helpLines = [
        style(" \u70E7\u997C\u8BBA\u575B TUI \xB7 \u7EDF\u4E00\u5FEB\u6377\u952E\u6307\u5357", ANSI.bold, ANSI.fgCyan),
        "",
        " \u3010\u5168\u5C40\u5BFC\u822A\uFF08\u5404\u89C6\u56FE\u7EDF\u4E00\uFF09\u3011",
        "   j / \u2193 , k / \u2191            \u5411\u4E0B / \u5411\u4E0A\u79FB\u52A8",
        "   PgDn / Ctrl+f / Space    \u5411\u4E0B\u7FFB\u6574\u9875",
        "   PgUp / Ctrl+b            \u5411\u4E0A\u7FFB\u6574\u9875",
        "   Ctrl+d / Ctrl+u          \u5411\u4E0B / \u5411\u4E0A\u7FFB\u534A\u9875",
        "   gg / Home , G / End      \u8DF3\u5230\u9876\u90E8 / \u5E95\u90E8",
        "   Enter / l / \u2192            \u6253\u5F00 / \u786E\u8BA4",
        "   h / \u2190 / Esc / q          \u8FD4\u56DE\u4E0A\u4E00\u9875\uFF08\u5217\u8868\u9875\u6309 q \u9000\u51FA\uFF09",
        "   Q / Ctrl+c               \u76F4\u63A5\u9000\u51FA TUI",
        "   ]                        \u52A0\u8F7D\u4E0B\u4E00\u9875\uFF08\u8D34\u5B50 / \u697C\u5C42 / \u901A\u77E5\u7EDF\u4E00\uFF09",
        "   R                        \u5237\u65B0\u5F53\u524D\u89C6\u56FE",
        "   o                        \u5728\u6D4F\u89C8\u5668\u6253\u5F00\u5F53\u524D\u8D34\u5B50",
        "   b / n / N / L            \u5207\u7248\u5757 / \u53D1\u65B0\u8D34 / \u901A\u77E5 / \u767B\u5F55\u6216\u9000\u51FA",
        "",
        " \u3010\u8D34\u5B50\u5217\u8868\u3011  s: \u5207\u6362\u6392\u5E8F\uFF08\u6700\u65B0\u56DE\u590D / \u6700\u65B0\u53D1\u5E03\uFF09",
        " \u3010\u901A\u77E5\u5217\u8868\u3011  m: \u5168\u90E8\u901A\u77E5\u6807\u4E3A\u5DF2\u8BFB",
        " \u3010\u8D34\u5B50\u8BE6\u60C5\u3011  }/Tab\u3001{/Shift+Tab: \u9009\u56DE\u590D\u76EE\u6807\u697C\u5C42  0: \u91CD\u7F6E\u4E3A\u4E3B\u8D34",
        "               r: \u56DE\u590D\u4E3B\u8D34\u6216\u9009\u4E2D\u697C\u5C42  e: \u5C55\u5F00\u66F4\u591A\u697C\u4E2D\u697C",
        " \u3010\u56DE\u590D/\u6B63\u6587\u8F93\u5165\u6846\u3011",
        "   Enter                    \u6362\u884C",
        "   Ctrl+Enter / Ctrl+S      \u53D1\u5E03 / \u53D1\u9001",
        "   Ctrl+E / Ctrl+U / Esc    \u5916\u90E8\u7F16\u8F91\u5668 / \u6E05\u7A7A / \u53D6\u6D88",
        "",
        style(" \u6309 Esc / q / Enter / \u7A7A\u683C\u5173\u95ED\u5E2E\u52A9", ANSI.fgGray)
      ];
      for (let i = 0; i < height; i++) {
        out.push(truncateWidth(helpLines[i] ?? "", cols));
      }
      return { lines: out };
    }
    if (this.modal?.kind === "newTopicBoard") {
      out.push(
        style(
          " \u53D1\u5E03\u65B0\u8D34 \xB7 \u8BF7\u9009\u62E9\u7248\u5757\uFF08j/k \u9009\u62E9\uFF0CEnter \u786E\u8BA4\uFF0CEsc \u53D6\u6D88\uFF09",
          ANSI.bold,
          ANSI.fgCyan
        )
      );
      out.push("");
      for (let i = 0; i < this.modal.boards.length && out.length < height; i++) {
        const f = this.modal.boards[i];
        const sel = i === this.modal.selectedIndex;
        const text = truncateWidth(
          `${sel ? "\u25B8 " : "  "}${f.name} (/${f.slug})${f.description ? ` \u2014 ${f.description}` : ""}`,
          cols
        );
        out.push(sel ? style(padEndWidth(text, cols), ANSI.inverse) : text);
      }
      while (out.length < height) out.push("");
      return { lines: out };
    }
    if (this.modal?.kind === "postingNotice") {
      const { notice, remaining } = this.modal;
      out.push(style(` ${notice.title}`, ANSI.bold, ANSI.fgYellow));
      out.push("");
      for (let i = 0; i < notice.items.length; i++) {
        const item = notice.items[i];
        const wrapped = wrapText(
          `${i + 1}. \u3010${item.heading}\u3011${item.text}`,
          Math.max(20, cols - 4)
        );
        for (const l of wrapped) {
          if (out.length < height - 3) {
            out.push(`  ${l}`);
          }
        }
        if (out.length < height - 3) out.push("");
      }
      out.push(
        remaining > 0 ? style(
          ` \u8BF7\u5148\u9605\u8BFB\u4EE5\u4E0A\u53D1\u8D34\u63D0\u793A\uFF0C\u5269\u4F59 ${remaining} \u79D2\u2026\uFF08\u6309 Esc \u53D6\u6D88\uFF09`,
          ANSI.bold,
          ANSI.fgYellow
        ) : style(
          ` \u5012\u8BA1\u65F6\u7ED3\u675F\uFF01\u6309 Enter \u786E\u8BA4\u300C${notice.button || "\u6211\u5DF2\u9605\u8BFB\uFF0C\u5F00\u59CB\u53D1\u8D34"}\u300D\uFF0C\u6216 Esc \u53D6\u6D88`,
          ANSI.bold,
          ANSI.fgGreen
        )
      );
      while (out.length < height) out.push("");
      return { lines: out };
    }
    if (this.modal?.kind === "input") {
      out.push(style(` ${this.modal.title}`, ANSI.bold, ANSI.fgCyan));
      out.push(style(` ${truncateWidth(this.modal.hint, cols - 2)}`, ANSI.fgGray));
      out.push("");
      const startRow = out.length;
      const availableRows = Math.max(1, height - startRow);
      const wrapWidth = Math.max(20, cols - 6);
      const logicalLines = this.modal.value.split("\n");
      const displayRows = [];
      for (let li = 0; li < logicalLines.length; li++) {
        const prefix = this.modal.multiline ? `${String(li + 1).padStart(2, " ")} \u2502 ` : "> ";
        const contPrefix = this.modal.multiline ? "   \u2502 " : "  ";
        const wrapped = wrapText(logicalLines[li], wrapWidth);
        for (let wi = 0; wi < wrapped.length; wi++) {
          displayRows.push(`${wi === 0 ? prefix : contPrefix}${wrapped[wi]}`);
        }
      }
      const visibleSlice = displayRows.length > availableRows ? displayRows.slice(displayRows.length - availableRows) : displayRows;
      for (const rowText of visibleSlice) {
        out.push(`  ${rowText}`);
      }
      const lastRow = visibleSlice[visibleSlice.length - 1] ?? "> ";
      cursor = {
        row: 1 + startRow + Math.max(0, visibleSlice.length - 1),
        col: Math.min(cols - 1, 2 + stringWidth(lastRow))
      };
      while (out.length < height) out.push("");
      return { lines: out, cursor };
    }
    while (out.length < height) out.push("");
    return { lines: out };
  }
  renderStatusBar(cols) {
    const msg = this.statusMessage || "\u5C31\u7EEA";
    const color = this.statusIsError ? ANSI.fgRed : ANSI.fgGreen;
    let right = "";
    if (this.view === "detail" && this.topicState) {
      const target = this.activeFloorIdx >= 0 ? `\u76EE\u6807: #${this.detailAnchors[this.activeFloorIdx]?.floorNo} @${this.detailAnchors[this.activeFloorIdx]?.authorName}` : "\u76EE\u6807: \u4E3B\u8D34";
      const pct = this.detailLines.length <= 1 ? 100 : Math.min(
        100,
        Math.round(
          (this.detailScroll + Math.max(1, this.screen.rows - 3)) / this.detailLines.length * 100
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
  renderHintsBar(cols) {
    let hints = "";
    if (this.modal?.kind === "input") {
      hints = this.modal.multiline ? "Ctrl+Enter/Ctrl+S:\u53D1\u5E03 | Enter:\u6362\u884C | Ctrl+E:\u5916\u90E8\u7F16\u8F91\u5668 | Ctrl+U:\u6E05\u7A7A | Esc:\u53D6\u6D88" : "Enter:\u786E\u8BA4 | Ctrl+U:\u6E05\u7A7A | Esc:\u53D6\u6D88";
    } else if (this.modal?.kind === "postingNotice") {
      hints = "Enter:\u786E\u8BA4\u5DF2\u9605\u8BFB(\u5012\u8BA1\u65F6\u7ED3\u675F\u540E) | Esc:\u53D6\u6D88";
    } else if (this.modal?.kind === "notice") {
      hints = "Enter/Esc/\u7A7A\u683C:\u5173\u95ED\u63D0\u793A";
    } else if (this.view === "topics") {
      hints = "j/k/\u2191/\u2193:\u79FB\u52A8 PgUp/PgDn/Space:\u7FFB\u9875 Enter:\u770B\u8D34 ]:\u4E0B\u4E00\u9875 b:\u7248\u5757 s:\u6392\u5E8F n:\u53D1\u8D34 N:\u901A\u77E5 R:\u5237\u65B0 o:\u6D4F\u89C8\u5668 L:\u767B\u5F55 ?:\u5E2E\u52A9 q:\u9000\u51FA";
    } else if (this.view === "detail") {
      hints = "j/k/\u2191/\u2193:\u6EDA\u52A8 PgUp/PgDn/Space:\u7FFB\u9875 }/{:\u9009\u697C\u5C42 0:\u4E3B\u8D34 r:\u56DE\u590D e:\u697C\u4E2D\u697C ]:\u4E0B\u4E00\u9875 R:\u5237\u65B0 o:\u6D4F\u89C8\u5668 h/Esc:\u8FD4\u56DE ?:\u5E2E\u52A9";
    } else if (this.view === "notifications") {
      hints = "j/k/\u2191/\u2193:\u79FB\u52A8 PgUp/PgDn/Space:\u7FFB\u9875 Enter:\u76F4\u8FBE\u8D34\u5B50 m:\u5168\u90E8\u5DF2\u8BFB ]:\u4E0B\u4E00\u9875 R:\u5237\u65B0 o:\u6D4F\u89C8\u5668 h/Esc:\u8FD4\u56DE";
    } else if (this.view === "boards") {
      hints = "j/k/\u2191/\u2193:\u9009\u62E9\u7248\u5757 PgUp/PgDn:\u7FFB\u9875 Enter:\u786E\u8BA4 h/Esc:\u8FD4\u56DE";
    }
    return style(truncateWidth(` ${hints}`, cols), ANSI.fgGray);
  }
};

// src/tui/cli.ts
function printHelp() {
  console.log(`\u70E7\u997C\u8BBA\u575B\u7EC8\u7AEF TUI (sbbbs-tui)

\u7528\u6CD5:
  sbbbs-tui [\u9009\u9879]

\u9009\u9879:
  --topic <id>         \u542F\u52A8\u540E\u76F4\u63A5\u6253\u5F00\u6307\u5B9A ID \u7684\u8D34\u5B50
  --base-url <url>     \u4E34\u65F6\u8986\u76D6\u8BBA\u575B\u5730\u5740\uFF08\u9ED8\u8BA4\u8BFB\u53D6\u5171\u4EAB\u914D\u7F6E https://sb.sb\uFF09
  --client-id <id>     \u4FDD\u5B58\u5E76\u4F7F\u7528\u7684 OIDC client_id
  --redirect-uri <uri> \u4FDD\u5B58\u5E76\u4F7F\u7528\u7684 OIDC \u56DE\u73AF\u56DE\u8C03\u5730\u5740
  --login              \u6267\u884C OIDC \u767B\u5F55\u5E76\u9000\u51FA
  --logout             \u9000\u51FA\u5F53\u524D OIDC \u767B\u5F55\u5E76\u6E05\u9664\u672C\u5730\u4F1A\u8BDD
  -h, --help           \u663E\u793A\u6B64\u5E2E\u52A9

\u914D\u7F6E\u6587\u4EF6\u8DEF\u5F84: ${getConfigFilePath()}
`);
}
async function main() {
  const args = process.argv.slice(2);
  let initialTopicId;
  let actionLogin = false;
  let actionLogout = false;
  const patch = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "-h" || a === "--help") {
      printHelp();
      return;
    }
    if (a === "--login") {
      actionLogin = true;
      continue;
    }
    if (a === "--logout") {
      actionLogout = true;
      continue;
    }
    if (a === "--topic" && args[i + 1]) {
      const id = Number(args[++i]);
      if (Number.isFinite(id) && id > 0) {
        initialTopicId = id;
      }
      continue;
    }
    if (a === "--base-url" && args[i + 1]) {
      patch.baseUrl = args[++i];
      continue;
    }
    if (a === "--client-id" && args[i + 1]) {
      patch.clientId = args[++i];
      continue;
    }
    if (a === "--redirect-uri" && args[i + 1]) {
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
    console.log("\u5DF2\u9000\u51FA\u70E7\u997C\u8BBA\u575B OIDC \u767B\u5F55\u3002");
    return;
  }
  if (actionLogin) {
    try {
      console.log("\u6B63\u5728\u6253\u5F00\u7CFB\u7EDF\u6D4F\u89C8\u5668\u5B8C\u6210 OIDC \u6388\u6743\u2026");
      const session = await client.login((url) => openSystemBrowser(url));
      console.log(
        `\u767B\u5F55\u6210\u529F\uFF1A${session.user?.username || "\u4F1A\u5458"}\uFF08\u4F1A\u8BDD\u5DF2\u4FDD\u5B58\u5E76\u4E0E VS Code \u63D2\u4EF6\u5171\u4EAB\uFF09`
      );
    } catch (err) {
      console.error(`\u767B\u5F55\u5931\u8D25\uFF1A${formatUserError(err)}`);
      process.exitCode = 1;
    }
    return;
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.error("\u8BF7\u5728\u4EA4\u4E92\u5F0F\u7EC8\u7AEF\uFF08TTY\uFF09\u4E2D\u8FD0\u884C sbbbs-tui\u3002");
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
//# sourceMappingURL=tui.js.map
