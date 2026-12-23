import 'reflect-metadata';
import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import { resolveTrustedProxyConfig, resolveTrustedProxyHops } from '../src/common/config/proxy.util';

const proxyaddr = require('proxy-addr');

let passed = 0;
function ok(cond: any, msg: string) {
  assert.ok(cond, msg);
  passed++;
  console.log('PASS', msg);
}

(() => {
  // 1. resolveTrustedProxyHops validation
  ok(resolveTrustedProxyHops({} as any) === 1, 'defaults TRUSTED_PROXY_HOPS to 1 when unset (Hostinger)');
  ok(resolveTrustedProxyHops({ TRUSTED_PROXY_HOPS: '' } as any) === 1, 'defaults empty string to 1');
  ok(resolveTrustedProxyHops({ TRUSTED_PROXY_HOPS: '0' } as any) === 0, 'accepts 0 for direct non-proxied traffic');
  ok(resolveTrustedProxyHops({ TRUSTED_PROXY_HOPS: '2' } as any) === 2, 'accepts 2 for Cloudflare + Traefik');
  ok(resolveTrustedProxyHops({ TRUSTED_PROXY_HOPS: ' 2 ' } as any) === 2, 'trims whitespace cleanly');

  for (const invalid of ['2abc', '-1', '1.5', 'true', '999', '11']) {
    const cfg = resolveTrustedProxyConfig({ TRUSTED_PROXY_HOPS: invalid } as any);
    ok(cfg.hops === 1 && cfg.usedFallback === true, `rejects invalid TRUSTED_PROXY_HOPS=${invalid} cleanly`);
  }

  // 2. Verify Express/proxy-addr behavior with TRUSTED_PROXY_HOPS=2 behind Cloudflare + Traefik
  // Packet path: Client (203.0.113.55) -> Cloudflare (172.68.10.2) -> Traefik (10.0.1.3) -> App
  // Attacker also injects a spoofed leftmost X-Forwarded-For entry (198.51.100.9).
  const compileTrust = require('express/lib/utils').compileTrust;
  const fakeReq: any = {
    headers: { 'x-forwarded-for': '198.51.100.9, 203.0.113.55, 172.68.10.2' },
    connection: { remoteAddress: '10.0.1.3' },
    socket: { remoteAddress: '10.0.1.3' },
  };
  ok(
    proxyaddr(fakeReq, compileTrust(resolveTrustedProxyHops({ TRUSTED_PROXY_HOPS: '2' } as any))) === '203.0.113.55',
    'trust proxy=2 resolves real client IP and ignores spoofed leftmost X-Forwarded-For',
  );
  ok(
    proxyaddr(fakeReq, compileTrust(resolveTrustedProxyHops({ TRUSTED_PROXY_HOPS: '1' } as any))) === '172.68.10.2',
    'trust proxy=1 stops at single immediate upstream proxy',
  );
  ok(
    proxyaddr(fakeReq, compileTrust(resolveTrustedProxyHops({ TRUSTED_PROXY_HOPS: '0' } as any))) === '10.0.1.3',
    'trust proxy=0 uses direct socket IP',
  );

  // 3. Static checks on backend source updates
  const mainSrc = fs.readFileSync(path.join(__dirname, '../src/main.ts'), 'utf8');
  ok(
    mainSrc.includes('resolveTrustedProxyConfig') &&
      mainSrc.includes("app.enableShutdownHooks(['SIGTERM', 'SIGINT'])"),
    'main.ts wires resolveTrustedProxyConfig and SIGTERM/SIGINT shutdown hooks',
  );

  const storageCtrlSrc = fs.readFileSync(
    path.join(__dirname, '../src/modules/storage/storage.controller.ts'),
    'utf8',
  );
  ok(
    /ip:\s*req\.ip\s*\|\|/.test(storageCtrlSrc),
    'StorageController prefers trusted req.ip over raw X-Forwarded-For header',
  );

  // 4. Verify Coolify root files if checked out at repo root (skipped safely in backend-only builds)
  const repoRoot = path.resolve(__dirname, '../..');
  const rootDockerfile = path.join(repoRoot, 'Dockerfile');
  const rootDockerignore = path.join(repoRoot, '.dockerignore');
  const rootDeployDoc = path.join(repoRoot, 'DEPLOY-COOLIFY.md');
  if (fs.existsSync(rootDockerfile)) {
    const df = fs.readFileSync(rootDockerfile, 'utf8');
    ok(df.includes('npm ci --include=dev'), 'Dockerfile builder installs devDependencies regardless of NODE_ENV');
    ok(df.includes('BUILD_STANDALONE=false'), 'Dockerfile pins BUILD_STANDALONE=false for static export');
    ok(df.includes('out/pandit/rohit-tiwari/index.html'), 'Dockerfile verifies Pandit HTML shell exists');
    ok(df.includes('COPY --from=api /app/dist-seed ./dist-seed'), 'Dockerfile copies compiled dist-seed');
    ok(
      df.includes('/data/uploads') && df.includes('/data/kyc') && df.includes('/data/avatar-pending'),
      'Dockerfile creates all 3 persistent storage dirs (/data/uploads, /data/kyc, /data/avatar-pending)',
    );
    ok(
      df.includes('MAINTENANCE_MODE') && df.includes('/api/v1/health/live') && df.includes('/api/v1/health/ready'),
      'Dockerfile HEALTHCHECK handles both MAINTENANCE_MODE live probe and normal DB ready probe',
    );
    ok(
      df.includes('${DATABASE_URL_UNPOOLED:-$DATABASE_URL}') &&
        df.includes('./node_modules/.bin/prisma migrate deploy && exec node dist/main.js'),
      'Dockerfile CMD sets DATABASE_URL_UNPOOLED fallback, runs pinned prisma binary, and execs PID 1 node',
    );
  }
  if (fs.existsSync(rootDockerignore)) {
    const di = fs.readFileSync(rootDockerignore, 'utf8');
    ok(
      di.includes('**/dist-seed') && di.includes('backend/public/client') && di.includes('backend/storage'),
      '.dockerignore excludes build artifacts, static client export, and runtime storage',
    );
  }
  if (fs.existsSync(rootDeployDoc)) {
    const doc = fs.readFileSync(rootDeployDoc, 'utf8');
    ok(
      doc.includes('avatar-pending') &&
        doc.includes('RedisIoAdapter') &&
        doc.includes('/api/v1/health/live') &&
        !doc.includes('C:\\Users\\'),
      'DEPLOY-COOLIFY.md documents avatar-pending, RedisIoAdapter, maintenance healthcheck, and contains no private paths',
    );
  }

  console.log(`\n${passed} passed, 0 failed`);
})();
