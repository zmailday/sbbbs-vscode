import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { NotificationReadTracker } from '../src/core/readTracker';
import { NotificationItem } from '../src/core/types';

function makeNotif(id: number, read: boolean): NotificationItem {
  return {
    id,
    kind: 'reply',
    kind_label: '回复',
    content: `msg ${id}`,
    content_html: `<p>msg ${id}</p>`,
    sender: { uid: 1, username: 'alice' },
    read,
    created_at: '2026-12-31T00:00:00Z',
    topic: { id: 100 + id, title: `t${id}`, url: `/t/${100 + id}/`, reply_id: id, reply_no: 1 },
  };
}

test('NotificationReadTracker tracks per-item reads across reloads and reaches 0 when all viewed', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sbbbs-read-test-'));
  try {
    const items = [makeNotif(1, false), makeNotif(2, false), makeNotif(3, true)];
    const t1 = new NotificationReadTracker(dir);
    t1.setAccount('https://sb.sb|1001');

    assert.equal(t1.computeEffectiveUnread(2, items), 2);
    assert.equal(t1.isRead(items[0]), false);

    // Click first unread item -> dot disappears, effective unread drops 2 -> 1
    t1.markViewed(1);
    assert.equal(t1.isRead(items[0]), true);
    assert.equal(t1.isRead(items[1]), false);
    assert.equal(t1.computeEffectiveUnread(2, items), 1);

    // Reload from disk in a fresh tracker (e.g. TUI or VS Code restart)
    const t2 = new NotificationReadTracker(dir);
    t2.setAccount('https://sb.sb|1001');
    assert.equal(t2.isRead(items[0]), true);
    assert.equal(t2.computeEffectiveUnread(2, items), 1);

    // Click second (last) unread item -> effective unread hits 0 -> caller syncs batch read
    t2.markViewed(2);
    assert.equal(t2.computeEffectiveUnread(2, items), 0);

    // After server reports unread=0, local cache prunes cleanly
    t2.pruneFromServer(
      items.map((i) => ({ ...i, read: true })),
      0
    );
    assert.equal(t2.isRead(makeNotif(1, false)), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
