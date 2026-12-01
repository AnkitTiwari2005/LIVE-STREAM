import 'reflect-metadata';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import {
  consumeEmailBucket,
  normalizeThrottlePath,
  shouldThrottleByEmail,
} from '../src/common/guards/token-aware-throttler.guard';
import { findPendingMigrations, resetMigrationCheckCache } from '../src/common/migration-check';
import { createRazorpayOrder, assertCaptured } from '../src/common/payments.util';
import { HealthController } from '../src/modules/health/health.controller';

let passed = 0;
let failed = 0;
const ok = (c: any, m: string) => {
  if (c) {
    passed++;
    console.log('PASS', m);
  } else {
    failed++;
    console.log('FAIL', m);
  }
};

(async () => {
  // 1. Per-email bucket: 8 per minute, independent per email, recovers after 60s
  const t0 = 1_000_000;
  let allowed = 0;
  for (let i = 0; i < 12; i++) if (consumeEmailBucket('login|a@x.com', t0 + i)) allowed++;
  ok(allowed === 8, 'per-email bucket allows 8 then blocks');
  ok(consumeEmailBucket('login|b@x.com', t0 + 20), 'a different email has its own bucket');
  ok(consumeEmailBucket('login|a@x.com', t0 + 61_000), 'bucket recovers after 60s (victim not locked out)');

  // 2. Trailing slashes and query strings must not bypass per-email or per-token throttle matching
  ok(
    normalizeThrottlePath('/api/v1/auth/login/?foo=bar') === '/api/v1/auth/login' &&
      shouldThrottleByEmail('POST', '/api/v1/auth/login/').matched === true &&
      shouldThrottleByEmail('GET', '/api/v1/auth/login').matched === false &&
      shouldThrottleByEmail('POST', '/api/v1/wallet/meter-tick/').matched === false,
    'trailing slashes normalized for per-email throttling without affecting GET or unrelated routes',
  );

  // 3. Raised per-IP auth limits for shared NAT / temple Wi-Fi
  const authSrc = fs.readFileSync(path.join(__dirname, '../src/modules/auth/auth.controller.ts'), 'utf8');
  const lim = (route: string) =>
    Number((authSrc.match(new RegExp(`limit: (\\d+), ttl: 60000 \\} \\}\\)\\s*@Post\\('${route}'\\)`)) || [])[1]);
  ok(
    lim('login') === 60 && lim('register') === 30 && lim('forgot-password') === 20,
    'auth per-IP limits raised for shared-IP users',
  );

  // 4. Pending-migration detection
  resetMigrationCheckCache();
  const fake = (names: string[] | Error) => ({
    $queryRaw: async () => {
      if (names instanceof Error) throw names;
      return names.map((n) => ({ migration_name: n }));
    },
  });
  const local = ['001', '002', '003'];
  ok(
    JSON.stringify(await findPendingMigrations(fake(['001', '002']), { local, ttlMs: 0 })) === '["003"]',
    'reports the pending migration',
  );
  ok(
    (await findPendingMigrations(fake(['001', '002', '003']), { local, ttlMs: 0 }))!.length === 0,
    'nothing pending when all applied',
  );
  ok(
    (await findPendingMigrations(fake(new Error('relation does not exist')), { local, ttlMs: 0 })) === null,
    'unknown (no _prisma_migrations) is not treated as pending',
  );
  ok(
    (await findPendingMigrations(fake([]), { local: null, ttlMs: 0 })) === null,
    'unknown when no migrations folder shipped',
  );

  // 5. HealthController readiness stays non-breaking by default on pending migrations, enforces 503 only when
  // STRICT_MIGRATION_READINESS=true, and never exposes internal migration filenames publicly.
  const prevStrict = process.env.STRICT_MIGRATION_READINESS;
  const mockPrismaPending: any = {
    $queryRaw: async (strings: TemplateStringsArray) => {
      const sql = strings.join(' ');
      if (sql.includes('_prisma_migrations')) return [];
      return [{ '?column?': 1 }];
    },
  };
  try {
    resetMigrationCheckCache();
    delete process.env.STRICT_MIGRATION_READINESS;
    const hcDefault = new HealthController(mockPrismaPending);
    const readyDefault = await hcDefault.getReady();
    ok(readyDefault.status === 'ready', '/health/ready stays ready by default when migrations pending externally');

    resetMigrationCheckCache();
    process.env.STRICT_MIGRATION_READINESS = 'true';
    const hcStrict = new HealthController(mockPrismaPending);
    let strictErr: any = null;
    try {
      await hcStrict.getReady();
    } catch (e) {
      strictErr = e;
    }
    const strictPayload = strictErr?.getResponse?.() || {};
    ok(
      strictErr?.getStatus?.() === 503 && !JSON.stringify(strictPayload).includes('2026'),
      '/health/ready returns 503 under STRICT_MIGRATION_READINESS=true without leaking migration names',
    );
  } finally {
    if (prevStrict === undefined) delete process.env.STRICT_MIGRATION_READINESS;
    else process.env.STRICT_MIGRATION_READINESS = prevStrict;
    resetMigrationCheckCache();
  }

  // 6. Razorpay: timeout / network failure / 5xx HTML -> clean 502 (not 500 or false 400)
  const realFetch = global.fetch;
  process.env.RAZORPAY_KEY_ID = 'rzp_test_x';
  process.env.RAZORPAY_KEY_SECRET = 's';
  let sawSignal = false;
  (global as any).fetch = async (_u: string, init: any) => {
    sawSignal = !!init?.signal;
    const e: any = new Error('t');
    e.name = 'TimeoutError';
    throw e;
  };
  try {
    await createRazorpayOrder(100, 'r', {});
    ok(false, 'createRazorpayOrder should throw on timeout');
  } catch (e: any) {
    ok(
      e.getStatus?.() === 502 && sawSignal && /timed out/i.test(e.message),
      'createRazorpayOrder: timeout signal set and mapped to 502',
    );
  }
  try {
    await assertCaptured('pay_1', 'order_1', 100);
    ok(false, 'assertCaptured should throw on timeout');
  } catch (e: any) {
    ok(
      e.getStatus?.() === 502,
      'assertCaptured: timeout mapped to 502 (order stays PENDING, webhook can still credit)',
    );
  }
  (global as any).fetch = async () =>
    new Response('<html>502 Bad Gateway</html>', { status: 502, headers: { 'content-type': 'text/html' } });
  try {
    await assertCaptured('pay_1', 'order_1', 100);
    ok(false, 'assertCaptured should throw 502 on upstream HTML error');
  } catch (e: any) {
    ok(e.getStatus?.() === 502, 'assertCaptured maps upstream 5xx HTML gateway error to 502 without SyntaxError');
  }
  (global as any).fetch = async () =>
    new Response(JSON.stringify({ order_id: 'order_1', amount: 100, status: 'authorized' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  try {
    await assertCaptured('pay_1', 'order_1', 100);
    ok(false, 'assertCaptured should reject authorized status');
  } catch (e: any) {
    ok(e.getStatus?.() === 400, 'assertCaptured rejects authorized/uncaptured payment with 400');
  }
  (global as any).fetch = async () =>
    new Response(JSON.stringify({ order_id: 'order_1', amount: 100, status: 'captured' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  let fine = true;
  try {
    await assertCaptured('pay_1', 'order_1', 100);
  } catch {
    fine = false;
  }
  ok(fine, 'assertCaptured succeeds on captured payment');
  global.fetch = realFetch;

  // 7. Redis adapter never gives up retrying after transient outage
  const ra = fs.readFileSync(path.join(__dirname, '../src/common/redis/redis-io.adapter.ts'), 'utf8');
  ok(
    /Math\.min\(times \* 500, 5000\)/.test(ra) && !/\? times \* 500 : null/.test(ra),
    'Redis adapter retry strategy is unbounded with capped backoff',
  );

  // 8. Applied slug migration stays checksum-intact so _prisma_migrations never drifts
  const migBytes = fs.readFileSync(
    path.join(__dirname, '../prisma/migrations/20261127000001_pandit_slug_and_deletion_request/migration.sql'),
  );
  const migSha = crypto.createHash('sha256').update(migBytes).digest('hex');
  ok(
    migSha === 'b241c6499d74131e5c6a67910c0068de7e8162854493138f97d7a2abd84e38ad',
    'applied 20261127000001 migration checksum preserved unchanged',
  );

  // 9. Payment checkout popups and login/wallet compliance crawling remain unblocked
  const mainSrc = fs.readFileSync(path.join(__dirname, '../src/main.ts'), 'utf8');
  ok(
    /same-origin-allow-popups/.test(mainSrc) &&
      !/['"]\/login\/['"]/.test(mainSrc) &&
      !/['"]\/wallet\/['"]/.test(mainSrc) &&
      /X-Robots-Tag/.test(mainSrc),
    'COOP allows payment popups and robots.txt leaves /login/ and /wallet/ crawlable with X-Robots-Tag noindex',
  );

  // 10. Dynamic sitemap.xml & llms.txt include curated pandit profiles and public catalog without duplicate schedule links
  const llmsBlock = mainSrc.slice(
    mainSrc.indexOf("expressApp.get('/llms.txt'"),
    mainSrc.indexOf("expressApp.get('/sitemap.xml'"),
  );
  ok(
    /rohit-tiwari/.test(mainSrc) &&
      /nandkishor-tripathi/.test(mainSrc) &&
      /\$\{siteOrigin\}\/pooja\//.test(llmsBlock) &&
      (llmsBlock.match(/\]\(\$\{siteOrigin\}\/schedule\/\)/g) || []).length === 1,
    'sitemap.xml includes curated pandit slugs and llms.txt covers /pooja/ cleanly without duplicate /schedule/',
  );

  // 11. ChatGateway waits for async handleConnection auth before handling immediate post-connect events
  const { ChatGateway } = require('../src/modules/chat/chat.gateway');
  const raceEmitted: Array<[string, any]> = [];
  let unlockUser!: () => void;
  const userGate = new Promise<void>((res) => {
    unlockUser = res;
  });
  const gwRace = new ChatGateway(
    {} as any,
    { getViewerList: async () => [{ identity: 'viewer-1', displayName: 'Amit', isGuest: false, joinedAtMs: 1 }] } as any,
    { verify: () => ({ sub: 'streamer-1', role: 'STREAMER' }) } as any,
    {
      user: {
        findUnique: async () => {
          await userGate;
          return {
            id: 'streamer-1',
            name: 'Pandit Ji',
            role: 'STREAMER',
            status: 'ACTIVE',
            deletedAt: null,
            passwordChangedAt: null,
          };
        },
      },
      stream: {
        findUnique: async () => ({
          id: 'stream-race-1',
          streamerId: 'streamer-1',
          visibility: 'PUBLIC',
          status: 'LIVE',
        }),
      },
    } as any,
    {} as any,
  );
  const raceSocket: any = {
    id: 'sock-race-1',
    handshake: { headers: {}, auth: { token: 'test-token' } },
    data: {},
    join: () => {},
    leave: () => {},
    emit: (ev: string, payload: any) => raceEmitted.push([ev, payload]),
  };
  const pendingConn = gwRace.handleConnection(raceSocket);
  const pendingViewersReq = gwRace.handleViewerListRequest(raceSocket, { streamId: 'stream-race-1' });
  const pendingVideoReqList = gwRace.handleVideoRequestsList(raceSocket, { streamId: 'stream-race-1' });
  unlockUser();
  await Promise.all([pendingConn, pendingViewersReq, pendingVideoReqList]);
  ok(
    raceEmitted.some(([ev, payload]) => ev === 'stream:viewer_list' && Array.isArray(payload) && payload[0]?.identity === 'viewer-1') &&
      raceEmitted.some(([ev, payload]) => ev === 'video:requests' && payload?.streamId === 'stream-race-1'),
    'ChatGateway resolves pending handleConnection auth before handling viewer_list and video_requests',
  );

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
