export interface TrustedProxyConfig {
  hops: number;
  raw: string | undefined;
  usedFallback: boolean;
}

const MAX_TRUSTED_PROXY_HOPS = 10;

/**
 * Resolves the reverse-proxy hop count Express should trust for `req.ip` and
 * `req.hostname` (`1` on Hostinger hcdn, `2` behind Cloudflare + Coolify Traefik).
 * Rejects non-digit strings (e.g. `"2abc"`), negatives, and absurdly large counts
 * (`> 10`) so untrusted `X-Forwarded-For` hops cannot bypass rate limits.
 */
export function resolveTrustedProxyConfig(
  env: NodeJS.ProcessEnv = process.env,
): TrustedProxyConfig {
  const raw = env.TRUSTED_PROXY_HOPS;
  if (raw === undefined || raw.trim() === '') {
    return { hops: 1, raw, usedFallback: false };
  }

  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return { hops: 1, raw, usedFallback: true };
  }

  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > MAX_TRUSTED_PROXY_HOPS) {
    return { hops: 1, raw, usedFallback: true };
  }

  return { hops: parsed, raw, usedFallback: false };
}

export function resolveTrustedProxyHops(env: NodeJS.ProcessEnv = process.env): number {
  return resolveTrustedProxyConfig(env).hops;
}
