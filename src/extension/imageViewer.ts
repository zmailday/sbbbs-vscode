import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { SbbbsClient } from '../core/client';
import { formatUserError } from '../core/errors';
import { openUrlInBrowser } from './browserFallback';

const IMAGE_CACHE_DIR = path.join(os.tmpdir(), 'sbbbs-vscode-images');

const MIME_TO_EXT: Record<string, string> = {
  'image/webp': '.webp',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/gif': '.gif',
  'image/avif': '.avif',
  'image/svg+xml': '.svg',
  'image/bmp': '.bmp',
  'image/x-icon': '.ico',
};

function guessExtension(urlStr: string, contentType: string): string {
  const mime = contentType.split(';')[0].trim().toLowerCase();
  if (MIME_TO_EXT[mime]) {
    return MIME_TO_EXT[mime];
  }
  try {
    const pathname = new URL(urlStr).pathname;
    const ext = path.extname(pathname).toLowerCase();
    if (/^\.(webp|png|jpe?g|gif|avif|svg|bmp|ico)$/.test(ext)) {
      return ext;
    }
  } catch {
    // ignore
  }
  return '.png';
}

function findCachedFile(hash: string): string | null {
  try {
    if (!fs.existsSync(IMAGE_CACHE_DIR)) {
      return null;
    }
    const match = fs
      .readdirSync(IMAGE_CACHE_DIR)
      .find((f) => f.startsWith(`${hash}.`));
    return match ? path.join(IMAGE_CACHE_DIR, match) : null;
  } catch {
    return null;
  }
}

/**
 * Downloads an image through SbbbsClient's resilient HTTP transport (with
 * Referer header & proxy support), caches it locally, and opens it directly
 * inside VS Code's built-in Image Viewer.
 */
export async function viewImageInVsCode(
  imageUrl: string,
  client: SbbbsClient
): Promise<void> {
  const resolved = client.resolveWebUrl(imageUrl);
  const hash = crypto
    .createHash('sha256')
    .update(resolved)
    .digest('hex')
    .slice(0, 16);

  try {
    let filePath = findCachedFile(hash);
    if (!filePath) {
      filePath = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: '正在加载图片…',
        },
        async () => {
          const { data, contentType } = await client.fetchBinary(resolved);
          const ext = guessExtension(resolved, contentType);
          fs.mkdirSync(IMAGE_CACHE_DIR, { recursive: true });
          const target = path.join(IMAGE_CACHE_DIR, `${hash}${ext}`);
          fs.writeFileSync(target, data);
          return target;
        }
      );
    }

    await vscode.commands.executeCommand(
      'vscode.open',
      vscode.Uri.file(filePath),
      {
        viewColumn: vscode.ViewColumn.Beside,
        preview: true,
      }
    );
  } catch (err) {
    const pick = await vscode.window.showErrorMessage(
      `在 VS Code 中打开图片失败：${formatUserError(err)}`,
      '在浏览器中打开'
    );
    if (pick === '在浏览器中打开') {
      await openUrlInBrowser(resolved, client.getConfig());
    }
  }
}
