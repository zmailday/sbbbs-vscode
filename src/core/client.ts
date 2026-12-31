import * as crypto from 'node:crypto';
import { SbbbsConfig, normalizeBaseUrl } from './config';
import { ApiErrorPayload, SbbbsApiError } from './errors';
import { createNodeHttpFetch } from './httpClient';
import {
  FetchLike,
  discoverOidc,
  performOidcLogin,
  refreshOidcToken,
  revokeOidcToken,
} from './oidc';
import { FileSessionStore, SessionStore } from './sessionStore';
import {
  CreateReplyResponse,
  CreateTopicResponse,
  FloorRepliesResponse,
  MeInfo,
  NotificationListResponse,
  NotificationsReadResponse,
  OidcSession,
  PostingNoticeAckResponse,
  PostingNoticeResponse,
  PostingNoticeStartResponse,
  SiteInfo,
  TopicDetailResponse,
  TopicKindFilter,
  TopicListResponse,
  TopicSort,
} from './types';

export interface ListTopicsOptions {
  forum?: string;
  sort?: TopicSort;
  kind?: TopicKindFilter;
  cursor?: string;
  limit?: number;
}

export interface GetTopicOptions {
  layout?: 'tree' | 'flat';
  order?: 'asc' | 'desc';
  cursor?: string;
  limit?: number;
  replyId?: number;
  replyNo?: number;
}

export interface ListNotificationsOptions {
  kinds?: string[];
  cursor?: string;
  limit?: number;
}

const REFRESH_SKEW_MS = 60_000;

export function generateIdempotencyKey(): string {
  return `sbbbs-${crypto.randomUUID()}`;
}

export class SbbbsClient {
  private config: SbbbsConfig;
  private readonly store: SessionStore;
  private readonly customFetchFn?: FetchLike;
  private fetchFn: FetchLike;
  private siteCache: SiteInfo | null = null;
  private siteCacheAt = 0;
  private onSessionChange?: (session: OidcSession | null) => void;
  private onLog?: (msg: string) => void;

  constructor(
    config: SbbbsConfig,
    options?: {
      store?: SessionStore;
      fetchFn?: FetchLike;
      onSessionChange?: (session: OidcSession | null) => void;
      onLog?: (msg: string) => void;
    }
  ) {
    this.config = { ...config, baseUrl: normalizeBaseUrl(config.baseUrl) };
    this.store = options?.store ?? new FileSessionStore();
    this.customFetchFn = options?.fetchFn;
    this.onLog = options?.onLog;
    this.fetchFn =
      options?.fetchFn ??
      createNodeHttpFetch({
        proxyUrl: this.config.proxyUrl || undefined,
        onLog: this.onLog,
      });
    this.onSessionChange = options?.onSessionChange;
  }

  public getConfig(): SbbbsConfig {
    return this.config;
  }

  public updateConfig(next: SbbbsConfig): void {
    const normalized = normalizeBaseUrl(next.baseUrl);
    if (normalized !== this.config.baseUrl) {
      this.siteCache = null;
      this.siteCacheAt = 0;
    }
    const proxyChanged = (next.proxyUrl || '') !== (this.config.proxyUrl || '');
    this.config = { ...next, baseUrl: normalized };
    if (proxyChanged && !this.customFetchFn) {
      this.fetchFn = createNodeHttpFetch({
        proxyUrl: this.config.proxyUrl || undefined,
        onLog: this.onLog,
      });
    }
  }

  public getBaseUrl(): string {
    return this.config.baseUrl;
  }

  public resolveWebUrl(relativeOrAbsolute: string): string {
    if (!relativeOrAbsolute) {
      return this.config.baseUrl;
    }
    if (/^https?:\/\//i.test(relativeOrAbsolute)) {
      return relativeOrAbsolute;
    }
    const base = this.siteCache?.base_url
      ? normalizeBaseUrl(this.siteCache.base_url)
      : this.config.baseUrl;
    if (relativeOrAbsolute.startsWith('/')) {
      return `${base}${relativeOrAbsolute}`;
    }
    return `${base}/${relativeOrAbsolute}`;
  }

  public async getSession(): Promise<OidcSession | null> {
    const session = await this.store.load();
    if (!session) {
      return null;
    }
    if (normalizeBaseUrl(session.baseUrl) !== this.config.baseUrl) {
      return null;
    }
    return session;
  }

  public async isSignedIn(): Promise<boolean> {
    return (await this.getSession()) !== null;
  }

  public async login(
    openBrowser: (url: string) => Promise<void> | void,
    options?: {
      signal?: AbortSignal;
      onProgress?: (message: string) => void;
      onLog?: (message: string) => void;
    }
  ): Promise<OidcSession> {
    const session = await performOidcLogin(
      this.config,
      this.store,
      openBrowser,
      {
        fetchFn: this.fetchFn,
        signal: options?.signal,
        onProgress: options?.onProgress,
        onLog: options?.onLog,
      }
    );

    // Enrich session with /api/v1/me/ when api:read is granted.
    try {
      const me = await this.getMe();
      session.user = {
        sub: session.user?.sub,
        uid: me.uid,
        username: me.username,
        level: me.level,
        levelName: me.level_name,
      };
      session.updatedAt = Date.now();
      await this.store.save(session);
    } catch {
      // Ignore if /me/ fails; basic OIDC userinfo is already saved.
    }

    this.siteCache = null;
    this.onSessionChange?.(session);
    return session;
  }

  public async logout(): Promise<void> {
    const session = await this.store.load();
    if (session?.refreshToken) {
      try {
        const discovery = await discoverOidc(this.config.baseUrl, this.fetchFn);
        await revokeOidcToken(
          discovery,
          {
            token: session.refreshToken,
            tokenTypeHint: 'refresh_token',
            clientId: session.clientId || this.config.clientId,
            clientSecret: this.config.clientSecret || undefined,
          },
          this.fetchFn
        );
      } catch {
        // Best-effort revoke
      }
    }
    await this.store.clear();
    this.siteCache = null;
    this.onSessionChange?.(null);
  }

  public async getSite(forceRefresh = false): Promise<SiteInfo> {
    if (
      !forceRefresh &&
      this.siteCache &&
      Date.now() - this.siteCacheAt < 5 * 60 * 1000
    ) {
      return this.siteCache;
    }
    const site = await this.request<SiteInfo>('GET', '/api/v1/site/', {
      authMode: 'optional',
    });
    this.siteCache = site;
    this.siteCacheAt = Date.now();
    return site;
  }

  public async getMe(): Promise<MeInfo> {
    return this.request<MeInfo>('GET', '/api/v1/me/', {
      authMode: 'required',
    });
  }

  public async listTopics(
    opts: ListTopicsOptions = {}
  ): Promise<TopicListResponse> {
    const query: Record<string, string | number | undefined> = {
      forum: opts.forum || undefined,
      sort: opts.sort || undefined,
      kind: opts.kind || undefined,
      cursor: opts.cursor || undefined,
      limit: opts.limit ?? this.config.pageSize,
    };
    return this.request<TopicListResponse>('GET', '/api/v1/topics/', {
      query,
      authMode: 'optional',
    });
  }

  public async getTopic(
    topicId: number,
    opts: GetTopicOptions = {}
  ): Promise<TopicDetailResponse> {
    const query: Record<string, string | number | undefined> = {
      layout: opts.layout ?? this.config.topicLayout,
      order: opts.order,
      cursor: opts.cursor || undefined,
      limit: opts.limit,
      reply_id: opts.replyId,
      reply: opts.replyNo,
    };
    return this.request<TopicDetailResponse>(
      'GET',
      `/api/v1/topics/${topicId}/`,
      {
        query,
        authMode: 'optional',
      }
    );
  }

  public async getFloorReplies(
    topicId: number,
    floorNo: number,
    opts: { cursor?: string; limit?: number } = {}
  ): Promise<FloorRepliesResponse> {
    return this.request<FloorRepliesResponse>(
      'GET',
      `/api/v1/topics/${topicId}/floors/${floorNo}/`,
      {
        query: {
          cursor: opts.cursor || undefined,
          limit: opts.limit,
        },
        authMode: 'optional',
      }
    );
  }

  public async createTopic(params: {
    forum: string;
    title: string;
    body: string;
    idempotencyKey?: string;
  }): Promise<CreateTopicResponse> {
    return this.request<CreateTopicResponse>('POST', '/api/v1/topics/', {
      body: {
        forum: params.forum,
        title: params.title,
        body: params.body,
      },
      idempotencyKey: params.idempotencyKey ?? generateIdempotencyKey(),
      authMode: 'required',
    });
  }

  public async createReply(
    topicId: number,
    body: string,
    idempotencyKey?: string
  ): Promise<CreateReplyResponse> {
    return this.request<CreateReplyResponse>(
      'POST',
      `/api/v1/topics/${topicId}/replies/`,
      {
        body: { body },
        idempotencyKey: idempotencyKey ?? generateIdempotencyKey(),
        authMode: 'required',
      }
    );
  }

  public async getPostingNotice(): Promise<PostingNoticeResponse> {
    return this.request<PostingNoticeResponse>(
      'GET',
      '/api/v1/me/posting-notice/',
      { authMode: 'required' }
    );
  }

  public async startPostingNotice(): Promise<PostingNoticeStartResponse> {
    return this.request<PostingNoticeStartResponse>(
      'POST',
      '/api/v1/me/posting-notice/start/',
      { body: {}, authMode: 'required' }
    );
  }

  public async acknowledgePostingNotice(): Promise<PostingNoticeAckResponse> {
    return this.request<PostingNoticeAckResponse>(
      'POST',
      '/api/v1/me/posting-notice/acknowledge/',
      { body: {}, authMode: 'required' }
    );
  }

  public async listNotifications(
    opts: ListNotificationsOptions = {}
  ): Promise<NotificationListResponse> {
    const kinds =
      opts.kinds && opts.kinds.length > 0 ? opts.kinds.join(',') : undefined;
    return this.request<NotificationListResponse>(
      'GET',
      '/api/v1/notifications/',
      {
        query: {
          kinds,
          cursor: opts.cursor || undefined,
          limit: opts.limit,
        },
        authMode: 'required',
      }
    );
  }

  public async markAllNotificationsRead(): Promise<NotificationsReadResponse> {
    return this.request<NotificationsReadResponse>(
      'POST',
      '/api/v1/notifications/read/',
      {
        body: {},
        authMode: 'required',
      }
    );
  }

  public async fetchBinary(
    rawUrl: string
  ): Promise<{ data: Uint8Array; contentType: string }> {
    const url = this.resolveWebUrl(rawUrl);
    const res = await this.fetchFn(url, {
      method: 'GET',
      headers: {
        Accept: 'image/*,*/*;q=0.8',
        Referer: `${this.getBaseUrl()}/`,
        'User-Agent': 'sbbbs-vscode/1.0.0',
      },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      throw new SbbbsApiError(
        res.status,
        `http_${res.status}`,
        `下载资源失败（HTTP ${res.status}）`
      );
    }
    const buf = new Uint8Array(await res.arrayBuffer());
    return {
      data: buf,
      contentType: res.headers.get('content-type') || '',
    };
  }

  private async ensureAccessToken(
    authMode: 'optional' | 'required'
  ): Promise<string | null> {
    const session = await this.getSession();
    if (!session) {
      if (authMode === 'required') {
        throw new SbbbsApiError(
          401,
          'unauthorized',
          '此操作需要登录，请先执行 OIDC 登录。'
        );
      }
      return null;
    }

    if (session.expiresAt - Date.now() <= REFRESH_SKEW_MS && session.refreshToken) {
      const refreshed = await this.refreshSessionOnce(session.accessToken);
      if (refreshed) {
        return refreshed.accessToken;
      }
      if (authMode === 'required') {
        throw new SbbbsApiError(
          401,
          'invalid_token',
          '登录令牌已过期，请重新执行 OIDC 登录。'
        );
      }
      return null;
    }

    return session.accessToken;
  }

  private async refreshSessionOnce(
    failedAccessToken: string
  ): Promise<OidcSession | null> {
    return this.store.withRefreshLock(async (latest) => {
      if (!latest || normalizeBaseUrl(latest.baseUrl) !== this.config.baseUrl) {
        return null;
      }
      // Another concurrent call or another process already rotated the token!
      if (
        latest.accessToken !== failedAccessToken &&
        latest.expiresAt - Date.now() > REFRESH_SKEW_MS
      ) {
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
            clientSecret: this.config.clientSecret || undefined,
          },
          this.fetchFn
        );

        const now = Date.now();
        const updated: OidcSession = {
          ...latest,
          accessToken: tokenRes.access_token,
          refreshToken: tokenRes.refresh_token ?? latest.refreshToken,
          idToken: tokenRes.id_token ?? latest.idToken,
          scope: tokenRes.scope ?? latest.scope,
          expiresAt: now + (tokenRes.expires_in ?? 900) * 1000,
          updatedAt: now,
        };
        await this.store.save(updated);
        this.onSessionChange?.(updated);
        return updated;
      } catch (err) {
        // Refresh token expired, revoked, or replayed -> logged out.
        if (
          err instanceof SbbbsApiError &&
          (err.status === 400 || err.status === 401 || err.code === 'invalid_grant')
        ) {
          await this.store.clear();
          this.onSessionChange?.(null);
          return null;
        }
        throw err;
      }
    });
  }

  private buildApiUrl(
    endpointPath: string,
    query?: Record<string, string | number | undefined>
  ): string {
    const normalizedPath = endpointPath.endsWith('/')
      ? endpointPath
      : `${endpointPath}/`;
    const url = new URL(`${this.config.baseUrl}${normalizedPath}`);
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== '') {
          url.searchParams.set(k, String(v));
        }
      }
    }
    return url.toString();
  }

  private async request<T>(
    method: 'GET' | 'POST',
    endpointPath: string,
    opts: {
      query?: Record<string, string | number | undefined>;
      body?: Record<string, unknown>;
      idempotencyKey?: string;
      authMode: 'optional' | 'required';
    }
  ): Promise<T> {
    const url = this.buildApiUrl(endpointPath, opts.query);
    let accessToken = await this.ensureAccessToken(opts.authMode);

    for (let attempt = 0; attempt < 2; attempt++) {
      const headers: Record<string, string> = {
        Accept: 'application/json',
        'User-Agent': 'sbbbs-vscode/1.0.0',
      };
      if (accessToken) {
        headers.Authorization = `Bearer ${accessToken}`;
      }
      if (method === 'POST') {
        headers['Content-Type'] = 'application/json';
      }
      if (opts.idempotencyKey) {
        headers['Idempotency-Key'] = opts.idempotencyKey;
      }

      const res = await this.fetchFn(url, {
        method,
        headers,
        body: method === 'POST' ? JSON.stringify(opts.body ?? {}) : undefined,
        signal: AbortSignal.timeout(20_000),
      });

      const text = await res.text();
      let payload: ApiErrorPayload | T | undefined;
      if (text) {
        try {
          payload = JSON.parse(text) as ApiErrorPayload | T;
        } catch {
          payload = undefined;
        }
      }

      if (res.ok) {
        return (payload ?? {}) as T;
      }

      const errPayload = (payload ?? {}) as ApiErrorPayload;
      const errCode =
        typeof errPayload.error === 'string'
          ? errPayload.error
          : `http_${res.status}`;
      const errDesc =
        typeof errPayload.error_description === 'string'
          ? errPayload.error_description
          : `请求失败（HTTP ${res.status}）`;

      // Per sb.sb API spec §一: on 401 invalid_token, refresh once and retry.
      if (
        attempt === 0 &&
        accessToken &&
        res.status === 401 &&
        (errCode === 'invalid_token' || errCode === 'unauthorized')
      ) {
        const refreshed = await this.refreshSessionOnce(accessToken);
        if (refreshed) {
          accessToken = refreshed.accessToken;
          continue;
        }
        // If optional auth (visitor read), retry once without auth header!
        if (opts.authMode === 'optional') {
          accessToken = null;
          continue;
        }
      }

      const retryAfterHeader = res.headers.get('retry-after');
      const retryAfter =
        typeof errPayload.retry_after === 'number'
          ? errPayload.retry_after
          : retryAfterHeader && /^\d+$/.test(retryAfterHeader)
          ? Number(retryAfterHeader)
          : undefined;

      throw new SbbbsApiError(res.status, errCode, errDesc, {
        retryAfter,
        remaining:
          typeof errPayload.remaining === 'number'
            ? errPayload.remaining
            : undefined,
        postingNoticeUrl:
          typeof errPayload.posting_notice === 'string'
            ? errPayload.posting_notice
            : undefined,
        reviewUrl:
          typeof errPayload.review_url === 'string'
            ? errPayload.review_url
            : undefined,
        raw: errPayload,
      });
    }

    throw new SbbbsApiError(500, 'unexpected', '请求重试超出次数');
  }
}
