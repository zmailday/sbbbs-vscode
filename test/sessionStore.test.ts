import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { FileSessionStore } from '../src/core/sessionStore';
import { OidcSession } from '../src/core/types';

test('FileSessionStore persists atomically and serializes concurrent refresh lock callers', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sbbbs-store-test-'));
  try {
    const store = new FileSessionStore(dir);
    assert.equal(await store.load(), null);

    const initial: OidcSession = {
      baseUrl: 'https://sb.sb',
      clientId: 'client_1',
      accessToken: 'tok_v1',
      refreshToken: 'ref_v1',
      expiresAt: Date.now() - 1000,
      updatedAt: Date.now(),
    };
    await store.save(initial);
    const loaded = await store.load();
    assert.equal(loaded?.accessToken, 'tok_v1');

    // Simulate two concurrent callers racing to refresh the same expired token
    let actualRefreshCalls = 0;
    const refreshIfStale = () =>
      store.withRefreshLock(async (latest) => {
        if (latest && latest.accessToken !== 'tok_v1') {
          return latest.accessToken;
        }
        actualRefreshCalls += 1;
        await new Promise((r) => setTimeout(r, 40));
        await store.save({
          ...initial,
          accessToken: 'tok_v2',
          refreshToken: 'ref_v2',
          expiresAt: Date.now() + 900_000,
          updatedAt: Date.now(),
        });
        return 'tok_v2';
      });

    const [r1, r2, r3] = await Promise.all([
      refreshIfStale(),
      refreshIfStale(),
      refreshIfStale(),
    ]);

    assert.equal(r1, 'tok_v2');
    assert.equal(r2, 'tok_v2');
    assert.equal(r3, 'tok_v2');
    assert.equal(actualRefreshCalls, 1, 'refresh token must only be exchanged once');

    await store.clear();
    assert.equal(await store.load(), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
