import assert from 'assert';
import { getOptimizedDatabaseUrl } from '../src/database/prisma.service';
import { HealthController } from '../src/modules/health/health.controller';

let pass = 0;
function t(name: string, fn: () => void) {
  fn();
  pass++;
  console.log(`PASS ${name}`);
}
const q = (u: string | undefined) => new URL(u as string).searchParams;

t('no DATABASE_URL -> undefined', () => assert.strictEqual(getOptimizedDatabaseUrl({} as any), undefined));

t('Neon URL: unchanged behaviour (limit/timeouts added, channel_binding stripped, no pgbouncer, no sslmode forced)', () => {
  const p = q(getOptimizedDatabaseUrl({ DATABASE_URL: 'postgresql://u:p@ep-x-pooler.ap-southeast-1.aws.neon.tech/db?sslmode=require&channel_binding=require' } as any));
  assert.strictEqual(p.get('sslmode'), 'require');
  assert.strictEqual(p.has('channel_binding'), false);
  assert.strictEqual(p.get('connection_limit'), '5');
  assert.strictEqual(p.get('pool_timeout'), '20');
  assert.strictEqual(p.get('connect_timeout'), '15');
  assert.strictEqual(p.has('pgbouncer'), false);
});

t('Supabase transaction pooler (6543) gets pgbouncer=true + sslmode=require', () => {
  const p = q(getOptimizedDatabaseUrl({ DATABASE_URL: 'postgresql://postgres.abcd:pw@aws-1-ap-south-1.pooler.supabase.com:6543/postgres' } as any));
  assert.strictEqual(p.get('pgbouncer'), 'true');
  assert.strictEqual(p.get('sslmode'), 'require');
});

t('explicit pgbouncer / sslmode are respected', () => {
  const p = q(getOptimizedDatabaseUrl({ DATABASE_URL: 'postgresql://u:p@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?pgbouncer=false&sslmode=verify-full' } as any));
  assert.strictEqual(p.get('pgbouncer'), 'false');
  assert.strictEqual(p.get('sslmode'), 'verify-full');
});

t('Supabase SESSION pooler (5432) is NOT marked pgbouncer', () => {
  const p = q(getOptimizedDatabaseUrl({ DATABASE_URL: 'postgresql://postgres.abcd:pw@aws-1-ap-south-1.pooler.supabase.com:5432/postgres' } as any));
  assert.strictEqual(p.has('pgbouncer'), false);
  assert.strictEqual(p.get('sslmode'), 'require');
});

t('non-Supabase host on 6543 still gets pgbouncer=true (PgBouncer default alt port)', () => {
  const p = q(getOptimizedDatabaseUrl({ DATABASE_URL: 'postgresql://u:p@db.example.com:6543/app' } as any));
  assert.strictEqual(p.get('pgbouncer'), 'true');
  assert.strictEqual(p.has('sslmode'), false);
});

t('local docker URL untouched except pool params', () => {
  const p = q(getOptimizedDatabaseUrl({ DATABASE_URL: 'postgresql://app:pw@postgres:5432/app?schema=public' } as any));
  assert.strictEqual(p.get('schema'), 'public');
  assert.strictEqual(p.has('pgbouncer'), false);
  assert.strictEqual(p.has('sslmode'), false);
});

t('DB_CONNECTION_LIMIT env honoured; existing connection_limit kept', () => {
  assert.strictEqual(q(getOptimizedDatabaseUrl({ DATABASE_URL: 'postgresql://u:p@h/db', DB_CONNECTION_LIMIT: '9' } as any)).get('connection_limit'), '9');
  assert.strictEqual(q(getOptimizedDatabaseUrl({ DATABASE_URL: 'postgresql://u:p@h/db?connection_limit=2', DB_CONNECTION_LIMIT: '9' } as any)).get('connection_limit'), '2');
});

t('unparseable URL is returned as-is (no throw)', () => {
  assert.strictEqual(getOptimizedDatabaseUrl({ DATABASE_URL: 'not a url' } as any), 'not a url');
});

(async () => {
  const bad: any = { $queryRaw: async () => { throw new Error("Can't reach database server at `aws-1-ap-south-1.pooler.supabase.com:6543`"); } };
  let err: any;
  try { await new HealthController(bad).getReady(); } catch (e) { err = e; }
  assert.strictEqual(err?.getStatus?.(), 503);
  assert.ok(!JSON.stringify(err.getResponse()).includes('supabase'), 'public 503 must not leak DB host');
  pass++; console.log('PASS /health/ready 503 does not leak the database host');
  const good: any = { $queryRaw: async () => [{ migration_name: 'x' }] };
  const r: any = await new HealthController(good).getReady();
  assert.strictEqual(r.status, 'ready');
  pass++; console.log('PASS /health/ready 200 when DB answers');
  console.log(`\n${pass} passed`);
})();
