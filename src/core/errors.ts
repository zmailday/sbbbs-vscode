export interface ApiErrorPayload {
  error?: string;
  error_description?: string;
  retry_after?: number;
  remaining?: number;
  posting_notice?: string;
  review_url?: string;
  [key: string]: unknown;
}

export class SbbbsApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly description: string;
  public readonly retryAfter?: number;
  public readonly remaining?: number;
  public readonly postingNoticeUrl?: string;
  public readonly reviewUrl?: string;
  public readonly raw?: ApiErrorPayload;

  constructor(
    status: number,
    code: string,
    description: string,
    extra?: {
      retryAfter?: number;
      remaining?: number;
      postingNoticeUrl?: string;
      reviewUrl?: string;
      raw?: ApiErrorPayload;
    }
  ) {
    super(description || `${code} (HTTP ${status})`);
    this.name = 'SbbbsApiError';
    this.status = status;
    this.code = code;
    this.description = description;
    this.retryAfter = extra?.retryAfter;
    this.remaining = extra?.remaining;
    this.postingNoticeUrl = extra?.postingNoticeUrl;
    this.reviewUrl = extra?.reviewUrl;
    this.raw = extra?.raw;
  }

  public isUnauthorized(): boolean {
    return (
      this.status === 401 ||
      this.code === 'unauthorized' ||
      this.code === 'invalid_token'
    );
  }

  public isPostingNoticeRequired(): boolean {
    return this.status === 403 && this.code === 'posting_notice_required';
  }

  public isPostingNoticeNotStarted(): boolean {
    return this.status === 409 && this.code === 'posting_notice_not_started';
  }

  public isPaidAction(): boolean {
    return this.status === 403 && this.code === 'paid_action';
  }

  public isFirstPostReview(): boolean {
    return this.status === 403 && this.code === 'first_post_review';
  }

  public isTooSoon(): boolean {
    return this.status === 429 && this.code === 'too_soon';
  }

  public isRateLimited(): boolean {
    return (
      this.status === 429 &&
      (this.code === 'rate_limited' || this.code === 'slow_down')
    );
  }

  public isMarketBoard(): boolean {
    return this.status === 400 && this.code === 'market_board';
  }
}

export function formatUserError(err: unknown): string {
  if (err instanceof SbbbsApiError) {
    if (err.isPaidAction()) {
      return `${err.description || '该操作需要消耗烧饼，第三方应用无法扣费'}（请在浏览器中完成）`;
    }
    if (err.isTooSoon()) {
      const wait = err.retryAfter ?? err.remaining;
      const suffix = typeof wait === 'number' ? `，请 ${wait} 秒后重试` : '';
      return `${err.description || '操作太频繁'}${suffix}`;
    }
    if (err.isRateLimited()) {
      return `${err.description || '触发接口速率限制'}，请稍后再试`;
    }
    if (err.isUnauthorized()) {
      return err.description || '登录已失效或未登录，请先执行 OIDC 登录';
    }
    if (err.isMarketBoard()) {
      return err.description || '交易/拼车版块需在网页集市表单发布，不支持普通接口发贴';
    }
    return err.description || `${err.code} (HTTP ${err.status})`;
  }
  if (err instanceof Error) {
    return err.message;
  }
  return String(err);
}
