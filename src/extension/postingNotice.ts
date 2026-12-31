import * as vscode from 'vscode';
import { SbbbsClient, generateIdempotencyKey } from '../core/client';
import { SbbbsApiError, formatUserError } from '../core/errors';
import { openUrlInBrowser } from './browserFallback';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Walks a first-time poster through sb.sb's mandatory 30-second posting notice
 * flow (`/api/v1/me/posting-notice/` -> `start` -> countdown -> `acknowledge`).
 * Returns true if acknowledged (or no longer required), false if cancelled.
 */
export async function handlePostingNoticeFlow(
  client: SbbbsClient
): Promise<boolean> {
  const noticeRes = await client.getPostingNotice();
  if (!noticeRes.required || !noticeRes.notice) {
    return true;
  }

  const notice = noticeRes.notice;
  const rulesText = notice.items
    .map((item, idx) => `${idx + 1}. 【${item.heading}】${item.text}`)
    .join('\n\n');

  const detail = [
    rulesText,
    notice.rules ? `\n${notice.rules.text} (${notice.rules.url})` : '',
    notice.note ? `\n${notice.note}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const startChoice = await vscode.window.showInformationMessage(
    notice.title,
    { modal: true, detail },
    `开始阅读计时（${notice.seconds} 秒）`
  );
  if (!startChoice) {
    return false;
  }

  const startRes = await client.startPostingNotice();
  if (!startRes.required) {
    return true;
  }

  let remaining = Math.max(0, startRes.remaining ?? notice.seconds);

  const completed = await vscode.window.withProgress<boolean>(
    {
      location: vscode.ProgressLocation.Notification,
      title: `烧饼论坛 · ${notice.title}`,
      cancellable: true,
    },
    async (progress, token) => {
      const total = Math.max(1, remaining);
      while (remaining > 0) {
        if (token.isCancellationRequested) {
          return false;
        }
        progress.report({
          message: `请阅读发贴提示，剩余 ${remaining} 秒…`,
          increment: 100 / total,
        });
        await sleep(1000);
        remaining -= 1;
      }
      return !token.isCancellationRequested;
    }
  );

  if (!completed) {
    return false;
  }

  const ackChoice = await vscode.window.showInformationMessage(
    `${notice.title} — 倒计时已完成`,
    { modal: true, detail },
    notice.button || '我已阅读，开始发贴'
  );
  if (!ackChoice) {
    return false;
  }

  try {
    await client.acknowledgePostingNotice();
    return true;
  } catch (err) {
    if (err instanceof SbbbsApiError && err.isTooSoon()) {
      const extraWait = err.remaining ?? err.retryAfter ?? 2;
      await sleep(extraWait * 1000);
      await client.acknowledgePostingNotice();
      return true;
    }
    if (err instanceof SbbbsApiError && err.isPostingNoticeNotStarted()) {
      return handlePostingNoticeFlow(client);
    }
    throw err;
  }
}

/**
 * Executes a write API call (createTopic / createReply) with:
 * - Stable Idempotency-Key across retries
 * - Automatic first-post notice handling (`403 posting_notice_required`)
 * - Helpful browser fallback buttons on `403 paid_action` / `403 first_post_review`
 */
export async function executeWriteWithGuidance<T>(
  client: SbbbsClient,
  fallbackWebUrl: string,
  action: (idempotencyKey: string) => Promise<T>
): Promise<T | null> {
  const idempotencyKey = generateIdempotencyKey();

  try {
    return await action(idempotencyKey);
  } catch (err) {
    if (err instanceof SbbbsApiError && err.isPostingNoticeRequired()) {
      const ok = await handlePostingNoticeFlow(client);
      if (!ok) {
        return null;
      }
      return await action(idempotencyKey);
    }

    if (err instanceof SbbbsApiError && err.isPaidAction()) {
      const pick = await vscode.window.showWarningMessage(
        formatUserError(err),
        '在浏览器中打开原贴'
      );
      if (pick === '在浏览器中打开原贴') {
        await openUrlInBrowser(fallbackWebUrl, client.getConfig());
      }
      return null;
    }

    if (err instanceof SbbbsApiError && err.isFirstPostReview()) {
      const url = err.reviewUrl
        ? client.resolveWebUrl(err.reviewUrl)
        : fallbackWebUrl;
      const pick = await vscode.window.showWarningMessage(
        formatUserError(err),
        '查看首贴审核进度'
      );
      if (pick === '查看首贴审核进度') {
        await openUrlInBrowser(url, client.getConfig());
      }
      return null;
    }

    throw err;
  }
}
