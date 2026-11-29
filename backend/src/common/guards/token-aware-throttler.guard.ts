import { ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerException, ThrottlerGuard } from '@nestjs/throttler';
import * as crypto from 'crypto';

/**
 * N10: /wallet/meter-tick is called once a minute by EVERY viewer. Keyed by IP, a temple hall,
 * a hostel or a mobile carrier's shared (CGNAT) address would trip the per-IP limit and the
 * viewers would be rejected with 429 (and stop being metered / get cut off).
 * For that one route the bucket is the caller's own access token instead of the IP.
 * A forged token only creates its own empty bucket and is rejected by JwtAuthGuard right after,
 * so this cannot be used to dodge the limit for a real account.
 */
const PER_TOKEN_ROUTES = ['/wallet/meter-tick'];

/**
 * Login-style routes are limited per IP (generous, because a temple hall / hostel / mobile carrier shares one
 * address) AND per target email regardless of IP, so password guessing or reset-email spam against ONE account
 * is still capped when the attacker rotates IPs. The email bucket is a 1-minute window: a victim is never locked
 * out for longer than that. Trailing slashes are stripped so `/auth/login/` cannot bypass the per-email limit.
 */
const PER_EMAIL_ROUTES = ['/auth/login', '/auth/register', '/auth/forgot-password', '/auth/resend-verification'];
const PER_EMAIL_LIMIT = Number(process.env.THROTTLE_PER_EMAIL_LIMIT) || 8;
const PER_EMAIL_WINDOW_MS = 60_000;
const emailHits = new Map<string, number[]>();
let lastSweep = 0;

export function normalizeThrottlePath(rawUrl: string | undefined): string {
  const path = String(rawUrl || '').split('?')[0].replace(/\/+$/, '');
  return path || '/';
}

export function shouldThrottleByEmail(method: string | undefined, rawUrl: string | undefined): {
  matched: boolean;
  path: string;
} {
  const path = normalizeThrottlePath(rawUrl);
  const matched =
    String(method || '').toUpperCase() === 'POST' && PER_EMAIL_ROUTES.some((r) => path.endsWith(r));
  return { matched, path };
}

export function consumeEmailBucket(email: string, now = Date.now()): boolean {
  if (now - lastSweep > PER_EMAIL_WINDOW_MS) {
    lastSweep = now;
    for (const [k, v] of emailHits) {
      if (!v.length || now - v[v.length - 1] > PER_EMAIL_WINDOW_MS) emailHits.delete(k);
    }
  }
  const hits = (emailHits.get(email) || []).filter((t) => now - t < PER_EMAIL_WINDOW_MS);
  if (hits.length >= PER_EMAIL_LIMIT) {
    emailHits.set(email, hits);
    return false;
  }
  hits.push(now);
  emailHits.set(email, hits);
  return true;
}

@Injectable()
export class TokenAwareThrottlerGuard extends ThrottlerGuard {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const ok = await super.canActivate(context);
    if (context.getType() !== 'http') return ok;
    const req: any = context.switchToHttp().getRequest();
    const { matched, path } = shouldThrottleByEmail(req?.method, req?.originalUrl || req?.url);
    if (matched) {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 254) : '';
      if (email && !consumeEmailBucket(`${path}|${email}`)) {
        throw new ThrottlerException();
      }
    }
    return ok;
  }

  protected async getTracker(req: Record<string, any>): Promise<string> {
    const path = normalizeThrottlePath(req.originalUrl || req.url);
    if (PER_TOKEN_ROUTES.some((r) => path.endsWith(r))) {
      const header: string | undefined = req.headers?.authorization;
      const raw: string | undefined =
        req.cookies?.access_token || (header?.startsWith('Bearer ') ? header.slice(7) : undefined);
      if (raw) {
        return 'tok:' + crypto.createHash('sha256').update(raw).digest('hex').slice(0, 32);
      }
    }
    return super.getTracker(req);
  }
}
