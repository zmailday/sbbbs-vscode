import * as fs from 'node:fs';
import * as path from 'node:path';
import { ensureConfigDir, getConfigDir } from './config';
import { NotificationItem } from './types';

interface StoredReadState {
  accountKey: string;
  ids: number[];
}

const MAX_TRACKED_IDS = 300;

/**
 * Tracks individually opened/viewed notifications locally because sb.sb only
 * provides a batch `POST /api/v1/notifications/read/` endpoint (no per-item
 * mark-read endpoint).
 *
 * When every unread notification has been viewed locally (effective unread
 * reaches 0), callers automatically invoke `POST /api/v1/notifications/read/`
 * so server state stays in sync without prematurely clearing unread items
 * the user hasn't opened yet.
 */
export class NotificationReadTracker {
  private readonly dir: string;
  private readonly filePath: string;
  private accountKey = '';
  private ids = new Set<number>();

  constructor(dir = getConfigDir()) {
    this.dir = dir;
    this.filePath = path.join(dir, 'read_notifications.json');
  }

  public setAccount(accountKey: string): void {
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

  public isRead(item: NotificationItem): boolean {
    return item.read || this.ids.has(item.id);
  }

  public computeEffectiveUnread(
    serverUnread: number,
    items: NotificationItem[]
  ): number {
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

  public markViewed(id: number): boolean {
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

  public pruneFromServer(
    items: NotificationItem[],
    serverUnread: number
  ): void {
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

  public clear(): void {
    this.ids.clear();
    try {
      if (fs.existsSync(this.filePath)) {
        fs.unlinkSync(this.filePath);
      }
    } catch {
      // ignore
    }
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(this.filePath)) {
        return;
      }
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as StoredReadState;
      if (
        parsed &&
        parsed.accountKey === this.accountKey &&
        Array.isArray(parsed.ids)
      ) {
        this.ids = new Set(
          parsed.ids.filter((n) => typeof n === 'number' && Number.isFinite(n))
        );
      }
    } catch {
      // ignore corrupted cache
    }
  }

  private saveToDisk(): void {
    if (!this.accountKey) {
      return;
    }
    try {
      ensureConfigDir(this.dir);
      const data: StoredReadState = {
        accountKey: this.accountKey,
        ids: Array.from(this.ids),
      };
      const tmp = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(data), {
        encoding: 'utf8',
        mode: 0o600,
      });
      try {
        fs.renameSync(tmp, this.filePath);
      } catch {
        fs.copyFileSync(tmp, this.filePath);
        try {
          fs.unlinkSync(tmp);
        } catch {
          // ignore
        }
      }
    } catch {
      // non-fatal
    }
  }
}
