import * as fs from 'node:fs';
import * as path from 'node:path';
import { ensureConfigDir, getConfigDir } from './config';
import { OidcSession } from './types';

export interface SessionStore {
  load(): Promise<OidcSession | null>;
  save(session: OidcSession): Promise<void>;
  clear(): Promise<void>;
  withRefreshLock<T>(
    fn: (latestSession: OidcSession | null) => Promise<T>
  ): Promise<T>;
}

const STALE_LOCK_MS = 30_000;
const LOCK_RETRY_MS = 40;
const LOCK_TIMEOUT_MS = 15_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * File-backed OIDC session store shared between the VS Code extension and the
 * standalone terminal TUI.
 *
 * Uses both an in-process queue and a cross-process lockfile around token
 * refreshes so rotating refresh tokens are never replayed concurrently
 * (replaying an old refresh token on sb.sb revokes the entire token chain).
 */
export class FileSessionStore implements SessionStore {
  private readonly dir: string;
  private readonly sessionPath: string;
  private readonly lockPath: string;
  private inProcessChain: Promise<unknown> = Promise.resolve();

  constructor(dir = getConfigDir()) {
    this.dir = dir;
    this.sessionPath = path.join(dir, 'session.json');
    this.lockPath = path.join(dir, 'session.lock');
  }

  public getPath(): string {
    return this.sessionPath;
  }

  public async load(): Promise<OidcSession | null> {
    try {
      if (!fs.existsSync(this.sessionPath)) {
        return null;
      }
      const raw = fs.readFileSync(this.sessionPath, 'utf8');
      const parsed = JSON.parse(raw) as OidcSession;
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        typeof parsed.accessToken !== 'string' ||
        !parsed.accessToken
      ) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  public async save(session: OidcSession): Promise<void> {
    ensureConfigDir(this.dir);
    const tmpPath = `${this.sessionPath}.${process.pid}.${Date.now()}.${Math.random()
      .toString(36)
      .slice(2, 8)}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(session, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
    try {
      fs.renameSync(tmpPath, this.sessionPath);
    } catch {
      // On Windows, rename over an open/antivirus-scanned file can rarely throw EPERM;
      // fall back to copy + unlink.
      fs.copyFileSync(tmpPath, this.sessionPath);
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        // ignore
      }
    }
  }

  public async clear(): Promise<void> {
    try {
      if (fs.existsSync(this.sessionPath)) {
        fs.unlinkSync(this.sessionPath);
      }
    } catch {
      // ignore
    }
  }

  public async withRefreshLock<T>(
    fn: (latestSession: OidcSession | null) => Promise<T>
  ): Promise<T> {
    const run = async (): Promise<T> => {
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
      () => undefined,
      () => undefined
    );
    return next;
  }

  private async acquireCrossProcessLock(): Promise<() => void> {
    const deadline = Date.now() + LOCK_TIMEOUT_MS;

    while (true) {
      try {
        const fd = fs.openSync(this.lockPath, 'wx', 0o600);
        try {
          fs.writeFileSync(
            fd,
            JSON.stringify({ pid: process.pid, at: Date.now() }),
            'utf8'
          );
        } finally {
          fs.closeSync(fd);
        }
        return () => {
          try {
            fs.unlinkSync(this.lockPath);
          } catch {
            // ignore
          }
        };
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code !== 'EEXIST') {
          throw err;
        }
        try {
          const stat = fs.statSync(this.lockPath);
          if (Date.now() - stat.mtimeMs > STALE_LOCK_MS) {
            fs.unlinkSync(this.lockPath);
            continue;
          }
        } catch {
          continue;
        }
        if (Date.now() >= deadline) {
          throw new Error('获取会话刷新锁超时，请稍后重试');
        }
        await sleep(LOCK_RETRY_MS);
      }
    }
  }
}
