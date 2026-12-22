import 'reflect-metadata';
import * as assert from 'assert';
import * as http from 'http';
import express from 'express';
import { Server as SocketIOServer } from 'socket.io';
import {
  MAINTENANCE_DEFAULT_ENABLED,
  isMaintenanceModeEnabled,
} from '../src/common/config/maintenance.config';
import {
  MAINTENANCE_RETRY_AFTER_SECONDS,
  createMaintenanceMiddleware,
  isMaintenancePassthrough,
  normalizeMaintenancePath,
  renderMaintenanceHtml,
  shouldServeMaintenanceJson,
} from '../src/common/middleware/maintenance.middleware';
import { CronTasksService } from '../src/jobs/cron-tasks.service';
import { ChatService } from '../src/modules/chat/chat.service';
import { PresenceService } from '../src/modules/chat/presence.service';
import { ChatGateway } from '../src/modules/chat/chat.gateway';
import { RedisIoAdapter } from '../src/common/redis/redis-io.adapter';

let passed = 0;
function ok(cond: any, msg: string) {
  assert.ok(cond, msg);
  passed++;
  console.log('PASS', msg);
}

async function httpRequest(
  baseUrl: string,
  method: string,
  reqPath: string,
  headers: Record<string, string> = {},
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const u = new URL(reqPath, baseUrl);
    const req = http.request(
      u,
      { method, headers, timeout: 5000 },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
        res.on('end', () => {
          resolve({
            status: res.statusCode || 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('timeout', () => req.destroy(new Error(`Request timeout: ${method} ${reqPath}`)));
    req.on('error', reject);
    req.end();
  });
}

(async () => {
  // 1. Maintenance toggle resolution
  ok(typeof MAINTENANCE_DEFAULT_ENABLED === 'boolean', 'MAINTENANCE_DEFAULT_ENABLED is boolean');
  ok(isMaintenanceModeEnabled({ MAINTENANCE_MODE: 'true' } as any) === true, 'env MAINTENANCE_MODE=true enables');
  ok(isMaintenanceModeEnabled({ MAINTENANCE_MODE: '1' } as any) === true, 'env MAINTENANCE_MODE=1 enables');
  ok(isMaintenanceModeEnabled({ MAINTENANCE_MODE: 'false' } as any) === false, 'env MAINTENANCE_MODE=false disables');
  ok(isMaintenanceModeEnabled({ MAINTENANCE_MODE: '0' } as any) === false, 'env MAINTENANCE_MODE=0 disables');
  ok(isMaintenanceModeEnabled({} as any) === MAINTENANCE_DEFAULT_ENABLED, 'unset env falls back to default flag');

  // 2. Helper functions
  ok(normalizeMaintenancePath('/api/v1/health/live/?x=1') === '/api/v1/health/live', 'normalizes trailing slash & query');
  ok(isMaintenancePassthrough('GET', '/api/v1/health/live') === true, 'allows GET /api/v1/health/live');
  ok(isMaintenancePassthrough('HEAD', '/robots.txt') === true, 'allows HEAD /robots.txt');
  ok(isMaintenancePassthrough('POST', '/robots.txt') === false, 'blocks POST /robots.txt');
  ok(isMaintenancePassthrough('POST', '/api/v1/payments/webhook') === true, 'allows POST Razorpay webhook');
  ok(isMaintenancePassthrough('GET', '/api/v1/payments/webhook') === false, 'blocks GET Razorpay webhook');
  ok(isMaintenancePassthrough('POST', '/api/v1/webhooks/livekit') === true, 'allows POST LiveKit webhook');
  ok(isMaintenancePassthrough('GET', '/.well-known/security.txt') === true, 'allows GET /.well-known/*');
  ok(isMaintenancePassthrough('GET', '/favicon.ico') === true, 'allows GET /favicon.ico');
  ok(isMaintenancePassthrough('GET', '/logo.webp') === true, 'allows GET /logo.webp');
  ok(shouldServeMaintenanceJson('/api/v1/streamers/public', {}) === true, 'serves JSON for /api/*');
  ok(shouldServeMaintenanceJson('/', { accept: 'application/json' }) === true, 'serves JSON for explicit application/json');
  ok(shouldServeMaintenanceJson('/', { accept: 'text/html,*/*' }) === false, 'serves HTML for browser Accept header');

  // 3. CSP-safe HTML template checks
  const html = renderMaintenanceHtml();
  ok(!/<script\b/i.test(html), 'maintenance HTML contains no <script> tags');
  ok(!/\son(?:click|load|error|submit)\s*=/i.test(html), 'maintenance HTML contains no inline event attributes');
  ok(!/\sstyle\s*=/i.test(html), 'maintenance HTML contains no inline style= attributes');
  ok(!/https?:\/\/fonts\.googleapis\.com/i.test(html), 'maintenance HTML loads no external font stylesheets');
  ok(html.includes('Param Darshan') && html.includes('परम दर्शन'), 'maintenance HTML renders bilingual branding');
  ok(html.includes('lang="hi"'), 'maintenance HTML includes Hindi section');

  // 4. Full HTTP server test with maintenance ON vs OFF
  const envState: any = { MAINTENANCE_MODE: 'true' };
  const app = express();
  app.use(createMaintenanceMiddleware(envState));
  app.get('/api/v1/health/live', (_req, res) => res.status(200).json({ status: 'ok' }));
  app.get('/api/v1/health/ready', (_req, res) => res.status(200).json({ status: 'ready' }));
  app.get('/api/v1/streamers/public', (_req, res) => res.status(200).json([{ slug: 'rohit-tiwari' }]));
  app.post('/api/v1/payments/webhook', (_req, res) => res.status(200).json({ received: true }));
  app.post('/api/v1/webhooks/livekit', (_req, res) => res.status(200).json({ ok: true }));
  app.get('/robots.txt', (_req, res) => res.type('text/plain').send('User-agent: *\nAllow: /\n'));
  app.get('/favicon.ico', (_req, res) => res.status(200).send('ico'));
  app.get('/logo.webp', (_req, res) => res.status(200).send('webp'));
  app.get('/.well-known/security.txt', (_req, res) => res.status(200).send('Contact: mailto:paramdarshan.com@gmail.com'));
  app.get('*', (_req, res) => res.status(200).send('<html><body>NORMAL_SITE</body></html>'));

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as any;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // Pages return 503 + strict non-cache + SEO preservation headers
    for (const p of ['/', '/pooja/', '/kundli/', '/pandit/rohit-tiwari/', '/sitemap.xml', '/uploads/avatars/a.jpg', '/_next/static/app.js']) {
      const r = await httpRequest(baseUrl, 'GET', p, { accept: 'text/html,*/*' });
      ok(r.status === 503, `maintenance ON: GET ${p} returns 503`);
      ok(r.headers['retry-after'] === MAINTENANCE_RETRY_AFTER_SECONDS, `maintenance ON: GET ${p} sets Retry-After`);
      ok(r.headers['x-robots-tag'] === 'noindex, nofollow', `maintenance ON: GET ${p} sets X-Robots-Tag noindex, nofollow`);
      ok(String(r.headers['cache-control'] || '').includes('no-store'), `maintenance ON: GET ${p} sets Cache-Control no-store`);
      ok(r.headers['surrogate-control'] === 'no-store' && r.headers['cdn-cache-control'] === 'no-store' && r.headers['expires'] === '0',
        `maintenance ON: GET ${p} bypasses CDN & mod_expires cache`);
    }

    const headRoot = await httpRequest(baseUrl, 'HEAD', '/', { accept: 'text/html' });
    ok(headRoot.status === 503 && headRoot.body === '', 'maintenance ON: HEAD / returns 503 with empty body');

    const apiPub = await httpRequest(baseUrl, 'GET', '/api/v1/streamers/public');
    const apiPubJson = JSON.parse(apiPub.body);
    ok(apiPub.status === 503 && apiPubJson.maintenance === true, 'maintenance ON: GET /api/v1/streamers/public returns JSON 503');

    const readyRes = await httpRequest(baseUrl, 'GET', '/api/v1/health/ready');
    ok(readyRes.status === 503, 'maintenance ON: GET /api/v1/health/ready returns 503');

    // Passthrough endpoints stay live
    const liveRes = await httpRequest(baseUrl, 'GET', '/api/v1/health/live');
    ok(liveRes.status === 200 && liveRes.body.includes('"ok"'), 'maintenance ON: GET /api/v1/health/live stays 200 OK');

    const robotsRes = await httpRequest(baseUrl, 'GET', '/robots.txt');
    ok(robotsRes.status === 200 && robotsRes.body.includes('Allow: /'), 'maintenance ON: GET /robots.txt stays 200 OK');

    const rzpRes = await httpRequest(baseUrl, 'POST', '/api/v1/payments/webhook');
    ok(rzpRes.status === 200, 'maintenance ON: POST /api/v1/payments/webhook stays 200 OK');

    const rzpGetRes = await httpRequest(baseUrl, 'GET', '/api/v1/payments/webhook');
    ok(rzpGetRes.status === 503, 'maintenance ON: GET /api/v1/payments/webhook is blocked with 503');

    const lkRes = await httpRequest(baseUrl, 'POST', '/api/v1/webhooks/livekit');
    ok(lkRes.status === 200, 'maintenance ON: POST /api/v1/webhooks/livekit stays 200 OK');

    const wellKnownRes = await httpRequest(baseUrl, 'GET', '/.well-known/security.txt');
    ok(wellKnownRes.status === 200, 'maintenance ON: GET /.well-known/security.txt stays 200 OK');

    const logoRes = await httpRequest(baseUrl, 'GET', '/logo.webp');
    const favRes = await httpRequest(baseUrl, 'GET', '/favicon.ico');
    ok(logoRes.status === 200 && favRes.status === 200, 'maintenance ON: /logo.webp & /favicon.ico stay 200 OK');

    // Flip maintenance OFF dynamically -> normal routes serve 200 immediately
    envState.MAINTENANCE_MODE = 'false';
    const restoredHome = await httpRequest(baseUrl, 'GET', '/', { accept: 'text/html' });
    const restoredApi = await httpRequest(baseUrl, 'GET', '/api/v1/streamers/public');
    ok(restoredHome.status === 200 && restoredHome.body.includes('NORMAL_SITE'), 'maintenance OFF: GET / serves normal site');
    ok(restoredApi.status === 200 && restoredApi.body.includes('rohit-tiwari'), 'maintenance OFF: API serves normal payload');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  // 5. Socket.IO + Services guard tests under MAINTENANCE_MODE=true
  const prevEnvMaintenance = process.env.MAINTENANCE_MODE;
  process.env.MAINTENANCE_MODE = 'true';
  try {
    // 5a. RedisIoAdapter allowRequest + Engine.IO handshake rejection + ChatGateway.afterInit middleware
    const sockHttp = http.createServer((_req, res) => {
      res.statusCode = 404;
      res.end('Not Found');
    });
    await new Promise<void>((resolve) => sockHttp.listen(0, '127.0.0.1', resolve));
    const ioAddr = sockHttp.address() as any;
    const ioUrl = `http://127.0.0.1:${ioAddr.port}`;

    const adapter = new RedisIoAdapter(sockHttp as any);
    const ioServer = adapter.createIOServer(0) as SocketIOServer;

    const registeredMiddlewares: Array<(socket: any, next: (err?: Error) => void) => void> = [];
    const gw = new ChatGateway(
      {} as any,
      { setGateway: () => {} } as any,
      { verify: () => null } as any,
      { user: { findUnique: async () => null } } as any,
      {} as any,
    );
    gw.afterInit({ use: (fn: any) => registeredMiddlewares.push(fn) } as any);
    ok(registeredMiddlewares.length === 1, 'ChatGateway.afterInit registers Socket.IO maintenance middleware');

    let mwErrOn: Error | undefined;
    registeredMiddlewares[0]({} as any, (e) => { mwErrOn = e; });
    ok(mwErrOn?.message === 'MAINTENANCE_MODE', 'ChatGateway namespace middleware rejects while maintenance is ON');

    const pollBlocked = await httpRequest(ioUrl, 'GET', '/socket.io/?EIO=4&transport=polling');
    ok(pollBlocked.status >= 400 && pollBlocked.body.includes('MAINTENANCE_MODE'),
      `Engine.IO polling handshake rejected when maintenance is ON (status=${pollBlocked.status})`);

    process.env.MAINTENANCE_MODE = 'false';
    let mwErrOff: Error | undefined;
    registeredMiddlewares[0]({} as any, (e) => { mwErrOff = e; });
    ok(!mwErrOff, 'ChatGateway namespace middleware allows while maintenance is OFF');

    const pollAllowed = await httpRequest(ioUrl, 'GET', '/socket.io/?EIO=4&transport=polling');
    ok(pollAllowed.status === 200 && pollAllowed.body.includes('"sid"'),
      'Engine.IO polling handshake succeeds when maintenance is OFF');

    await new Promise<void>((resolve) => ioServer.close(() => resolve()));
    await new Promise<void>((resolve) => sockHttp.close(() => resolve()));

    // 5b. Crons, ChatService, PresenceService do ZERO DB/LiveKit calls under maintenance
    process.env.MAINTENANCE_MODE = 'true';
    let touched = 0;
    const bombPrisma: any = new Proxy({}, {
      get: (_t, prop) => {
        if (prop === 'then') return undefined;
        return new Proxy({}, {
          get: () => () => { touched++; throw new Error(`DB should not be touched during maintenance (${String(prop)})`); },
        });
      },
    });
    const bombVideo: any = {
      endRoom: async () => { touched++; throw new Error('Video should not be called'); },
      listActiveRooms: async () => { touched++; throw new Error('Video should not be called'); },
      listParticipants: async () => { touched++; throw new Error('Video should not be called'); },
      kickParticipant: async () => { touched++; throw new Error('Video should not be called'); },
    };
    const cronSvc = new CronTasksService(
      bombPrisma,
      { dispatch15MinuteReminders: async () => { touched++; throw new Error('Reminders should not run'); } } as any,
      bombVideo,
    );
    cronSvc.onModuleInit();
    await cronSvc.handleStreamDisconnectWatchdog();
    await cronSvc.reconcileLiveRooms();
    await cronSvc.handleCoinMeterWatchdog();
    await cronSvc.dispatchReminders();
    await cronSvc.performDataRetentionPurge();

    const chatSvc = new ChatService(bombPrisma);
    chatSvc.onModuleInit();

    const presenceSvc = new PresenceService(bombPrisma, bombVideo);
    await presenceSvc.reconcileAll();

    ok(touched === 0, 'Crons, ChatService, and PresenceService execute 0 DB/video calls during maintenance');
  } finally {
    if (prevEnvMaintenance === undefined) delete process.env.MAINTENANCE_MODE;
    else process.env.MAINTENANCE_MODE = prevEnvMaintenance;
  }

  console.log(`\n${passed} passed, 0 failed`);
})();
