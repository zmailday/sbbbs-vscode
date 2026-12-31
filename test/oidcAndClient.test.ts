import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { SbbbsClient } from '../src/core/client';
import { DEFAULT_CONFIG } from '../src/core/config';
import { SbbbsApiError } from '../src/core/errors';
import { base64UrlEncode, clearDiscoveryCache } from '../src/core/oidc';
import { FileSessionStore } from '../src/core/sessionStore';

async function startMockSbbbsServer() {
  let lastCodeChallenge = '';
  let lastIdempotencyKey = '';
  let refreshCount = 0;
  let revokedToken = '';
  let currentAccessToken = 'at_v1';
  let currentRefreshToken = 'rt_v1';
  let noticeRequired = true;
  let noticeStarted = false;

  const server = http.createServer(async (req, res) => {
    const host = req.headers.host || '127.0.0.1';
    const url = new URL(req.url || '/', `http://${host}`);

    const readBody = async (): Promise<string> => {
      const chunks: Buffer[] = [];
      for await (const c of req) {
        chunks.push(Buffer.from(c));
      }
      return Buffer.concat(chunks).toString('utf8');
    };

    const sendJson = (status: number, data: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    };

    const origin = `http://${host}`;

    if (url.pathname === '/.well-known/openid-configuration') {
      return sendJson(200, {
        issuer: `${origin}/oidc`,
        authorization_endpoint: `${origin}/oidc/authorize`,
        token_endpoint: `${origin}/oidc/token`,
        userinfo_endpoint: `${origin}/oidc/userinfo`,
        revocation_endpoint: `${origin}/oidc/revoke`,
      });
    }

    if (url.pathname === '/oidc/token' && req.method === 'POST') {
      const form = new URLSearchParams(await readBody());
      const grantType = form.get('grant_type');
      if (grantType === 'authorization_code') {
        const verifier = form.get('code_verifier') || '';
        const expected = base64UrlEncode(
          crypto.createHash('sha256').update(verifier, 'ascii').digest()
        );
        if (expected !== lastCodeChallenge) {
          return sendJson(400, {
            error: 'invalid_grant',
            error_description: 'PKCE verifier mismatch',
          });
        }
        return sendJson(200, {
          access_token: currentAccessToken,
          refresh_token: currentRefreshToken,
          token_type: 'Bearer',
          expires_in: 900,
          scope: 'openid profile api:read api:write offline_access',
        });
      }
      if (grantType === 'refresh_token') {
        const rt = form.get('refresh_token');
        if (rt !== currentRefreshToken) {
          return sendJson(400, {
            error: 'invalid_grant',
            error_description: 'Refresh token replayed or invalid',
          });
        }
        refreshCount += 1;
        currentAccessToken = `at_v${refreshCount + 1}`;
        currentRefreshToken = `rt_v${refreshCount + 1}`;
        return sendJson(200, {
          access_token: currentAccessToken,
          refresh_token: currentRefreshToken,
          token_type: 'Bearer',
          expires_in: 900,
          scope: 'openid profile api:read api:write offline_access',
        });
      }
    }

    if (url.pathname === '/oidc/userinfo') {
      if (req.headers.authorization !== `Bearer ${currentAccessToken}`) {
        return sendJson(401, { error: 'invalid_token' });
      }
      return sendJson(200, { sub: 'sub_123', preferred_username: 'tester' });
    }

    if (url.pathname === '/oidc/revoke' && req.method === 'POST') {
      const form = new URLSearchParams(await readBody());
      revokedToken = form.get('token') || '';
      return sendJson(200, {});
    }

    if (url.pathname === '/api/v1/site/') {
      return sendJson(200, {
        name: '烧饼',
        base_url: origin,
        url_scheme: {
          topic_prefix: 't',
          forum_prefix: 'go',
          user_prefix: 'u',
          seo_slugs: false,
        },
        forums: [
          {
            id: 1,
            slug: 'general',
            name: '综合讨论',
            description: '综合版块',
            url: '/go/general/',
            can_post: true,
            can_reply: true,
            post_interval_seconds: 0,
          },
        ],
        limits: {
          topic_max_chars: 20000,
          reply_max_chars: 10000,
          topic_title_max_runes: 120,
          post_interval_seconds: 5,
          topics_per_page: 30,
          replies_per_page: 30,
        },
      });
    }

    if (url.pathname === '/api/v1/me/') {
      if (req.headers.authorization !== `Bearer ${currentAccessToken}`) {
        return sendJson(401, {
          error: 'invalid_token',
          error_description: '令牌无效',
        });
      }
      return sendJson(200, {
        uid: 8888,
        username: 'tester',
        level: 4,
        level_name: '资深烧饼',
        email_verified: true,
        can_speak: true,
        can_manage: false,
        in_debt: false,
        unread_notifications: 2,
        topic_count: 1,
        reply_count: 5,
      });
    }

    if (url.pathname === '/api/v1/notifications/') {
      if (req.headers.authorization !== `Bearer ${currentAccessToken}`) {
        return sendJson(401, {
          error: 'invalid_token',
          error_description: '令牌已过期',
        });
      }
      return sendJson(200, {
        notifications: [
          {
            id: 1,
            kind: 'reply',
            kind_label: '回复',
            content: '回复了你',
            content_html: '<p>回复了你</p>',
            sender: { uid: 1001, username: 'alice' },
            read: false,
            created_at: '2026-12-30T10:00:00Z',
            topic: {
              id: 1024,
              title: '测试贴子',
              url: '/t/1024/',
              reply_id: 9,
              reply_no: 2,
            },
          },
        ],
        unread: 1,
        total: 1,
        next: '',
      });
    }

    if (url.pathname === '/api/v1/notifications/read/' && req.method === 'POST') {
      if (req.headers.authorization !== `Bearer ${currentAccessToken}`) {
        return sendJson(401, { error: 'invalid_token' });
      }
      return sendJson(200, { unread: 0 });
    }

    if (url.pathname === '/api/v1/me/posting-notice/') {
      return sendJson(200, {
        required: noticeRequired,
        notice: noticeRequired
          ? {
              title: '发贴前请阅读',
              items: [{ heading: '规则1', text: '文明交流' }],
              button: '我已阅读',
              note: '仅首次显示',
              seconds: 1,
              remaining: null,
            }
          : undefined,
      });
    }

    if (url.pathname === '/api/v1/me/posting-notice/start/' && req.method === 'POST') {
      noticeStarted = true;
      return sendJson(200, { required: true, remaining: 0 });
    }

    if (
      url.pathname === '/api/v1/me/posting-notice/acknowledge/' &&
      req.method === 'POST'
    ) {
      if (!noticeStarted) {
        return sendJson(409, { error: 'posting_notice_not_started' });
      }
      noticeRequired = false;
      return sendJson(200, { required: false, message: '可以开始发贴了' });
    }

    if (url.pathname === '/api/v1/topics/1024/replies/' && req.method === 'POST') {
      if (req.headers.authorization !== `Bearer ${currentAccessToken}`) {
        return sendJson(401, { error: 'invalid_token' });
      }
      lastIdempotencyKey = String(req.headers['idempotency-key'] || '');
      if (noticeRequired) {
        return sendJson(403, {
          error: 'posting_notice_required',
          error_description: '发贴前请先阅读发贴提示',
          posting_notice: `${origin}/api/v1/me/posting-notice/`,
        });
      }
      const parsed = JSON.parse(await readBody()) as { body: string };
      return sendJson(201, {
        id: 55,
        no: 3,
        parent_no: 1,
        root_no: 1,
        topic_id: 1024,
        url: '/t/1024/?reply_id=55',
        held: false,
        message: '回复成功',
        reply: {
          id: 55,
          no: 3,
          parent_no: 1,
          root_no: 1,
          author: { uid: 8888, username: 'tester' },
          body_html: `<p>${parsed.body}</p>`,
          created_at: '2026-12-30T12:00:00Z',
        },
      });
    }

    sendJson(404, { error: 'not_found', error_description: `Unknown ${url.pathname}` });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    setExpectedChallenge(c: string) {
      lastCodeChallenge = c;
    },
    invalidateAccessToken() {
      currentAccessToken = 'expired_on_server';
    },
    getStats() {
      return { refreshCount, revokedToken, lastIdempotencyKey };
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

test('End-to-end OIDC PKCE login, auto-refresh on 401, posting-notice flow, notifications, and logout', async () => {
  clearDiscoveryCache();
  const mock = await startMockSbbbsServer();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sbbbs-e2e-'));
  const callbackPort = 18000 + Math.floor(Math.random() * 10000);
  const redirectUri = `http://127.0.0.1:${callbackPort}/callback`;

  try {
    const store = new FileSessionStore(tmpDir);
    const client = new SbbbsClient(
      {
        ...DEFAULT_CONFIG,
        baseUrl: mock.baseUrl,
        clientId: 'demo_public_client',
        redirectUri,
      },
      { store }
    );

    // 1. Visitor read works without login
    const site = await client.getSite();
    assert.equal(site.name, '烧饼');
    assert.equal(site.forums[0].slug, 'general');

    // 2. Full OIDC + PKCE S256 login via loopback /start -> 302 authorize -> /callback
    const session = await client.login(async (startUrl) => {
      assert.equal(startUrl, `http://127.0.0.1:${callbackPort}/start`);
      const startRes = await fetch(startUrl, { redirect: 'manual' });
      assert.equal(startRes.status, 302);
      const authUrl = startRes.headers.get('location')!;
      assert.ok(authUrl);
      assert.equal(
        authUrl.includes('%253A'),
        false,
        'redirect_uri must not be double-encoded'
      );

      const parsed = new URL(authUrl);
      assert.equal(parsed.searchParams.get('response_type'), 'code');
      assert.equal(parsed.searchParams.get('code_challenge_method'), 'S256');
      assert.equal(parsed.searchParams.get('client_id'), 'demo_public_client');
      assert.equal(parsed.searchParams.get('redirect_uri'), redirectUri);
      assert.equal(
        parsed.searchParams.get('scope')?.includes('api:messages'),
        false
      );

      mock.setExpectedChallenge(parsed.searchParams.get('code_challenge')!);
      const state = parsed.searchParams.get('state')!;
      const cbUrl = `${redirectUri}?code=test_auth_code&state=${encodeURIComponent(state)}`;
      const cbRes = await fetch(cbUrl);
      assert.equal(cbRes.status, 200);
    });

    assert.equal(session.user?.username, 'tester');
    assert.equal(session.user?.uid, 8888);

    // 3. Simulate expired access token on server -> concurrent 401 calls trigger ONE single refresh
    mock.invalidateAccessToken();
    const [notifA, notifB] = await Promise.all([
      client.listNotifications(),
      client.listNotifications(),
    ]);
    assert.equal(notifA.unread, 1);
    assert.equal(notifB.notifications[0].topic?.id, 1024);
    assert.equal(mock.getStats().refreshCount, 1);

    const readRes = await client.markAllNotificationsRead();
    assert.equal(readRes.unread, 0);

    // 4. First-post notice flow + Idempotency-Key preservation
    const idempKey = 'sbbbs-test-key-001';
    await assert.rejects(
      () => client.createReply(1024, '@alice #1 第一次回复', idempKey),
      (err: unknown) =>
        err instanceof SbbbsApiError && err.isPostingNoticeRequired()
    );
    const notice = await client.getPostingNotice();
    assert.equal(notice.required, true);
    await client.startPostingNotice();
    await client.acknowledgePostingNotice();

    const replyRes = await client.createReply(
      1024,
      '@alice #1 第一次回复',
      idempKey
    );
    assert.equal(replyRes.no, 3);
    assert.equal(mock.getStats().lastIdempotencyKey, idempKey);

    // 5. Logout revokes latest rotated refresh token and clears session
    await client.logout();
    assert.equal(await client.isSignedIn(), false);
    assert.equal(mock.getStats().revokedToken, 'rt_v2');
  } finally {
    await mock.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
