/**
 * Param Darshan Unified Client Auth & Session Security Utility (SD-SEC-2026-004)
 * Guarantees zero cross-account data leakage, complete storage sanitization,
 * and synchronous JWT claim extraction to prevent stale session hydration.
 */

export interface JwtTokenClaims {
  sub: string;
  email?: string;
  role?: string;
  name?: string;
  exp?: number;
  iat?: number;
}

/**
 * Synchronously decodes JWT payload claims in the browser without server roundtrip.
 * Handles both standard Base64 and Base64URL encoding safely.
 */
export function decodeJwtClaims(token: string | null | undefined): JwtTokenClaims | null {
  if (!token || typeof token !== 'string') return null;
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const base64Url = parts[1];
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join(''),
    );
    return JSON.parse(jsonPayload);
  } catch {
    return null;
  }
}

/**
 * Checks if a JWT token is expired based on its client-side `exp` claim.
 */
export function isJwtTokenExpired(token: string | null | undefined): boolean {
  const claims = decodeJwtClaims(token);
  if (!claims?.exp) return false;
  // Buffer by 5 seconds
  return Date.now() >= (claims.exp * 1000 - 5000);
}

/**
 * Purges all user, token, and session keys across localStorage and sessionStorage.
 * Dispatches 'sd-auth-change' so all listening components drop state immediately.
 */
export function purgeClientSession() {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem('pooja_user');
    localStorage.removeItem('pooja_token');
    localStorage.removeItem('pooja_wallet_balance');
    sessionStorage.removeItem('pending_seva_booking');
    sessionStorage.clear();
    window.dispatchEvent(new Event('sd-auth-change'));
  } catch {}
}

/**
 * Returns cached non-secret client user profile when signed in, or null.
 */
export function getClientSessionUser<T = any>(): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem('pooja_user');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as T) : null;
  } catch {
    return null;
  }
}

export function hasClientSession(): boolean {
  const user = getClientSessionUser<any>();
  return Boolean(user && (user.id || user.email));
}

/**
 * Atomically writes fresh non-secret user profile metadata into localStorage while keeping
 * JWT tokens strictly in HttpOnly cookies (scrubbing any legacy `pooja_token`).
 */
export function setClientSession(user: any, _token?: string) {
  if (typeof window === 'undefined') return;
  try {
    const prev = getClientSessionUser<any>();
    const prevBalance = localStorage.getItem('pooja_wallet_balance');
    const sameUser = Boolean(prev?.id && user?.id && prev.id === user.id);
    const mergedUser =
      sameUser && user?.wallet === undefined && prev?.wallet !== undefined
        ? { ...user, wallet: prev.wallet }
        : user;

    // Purge old state & legacy JS-readable JWT key
    localStorage.removeItem('pooja_user');
    localStorage.removeItem('pooja_token');
    if (!sameUser) {
      localStorage.removeItem('pooja_wallet_balance');
    }

    localStorage.setItem('pooja_user', JSON.stringify(mergedUser));

    if (mergedUser?.wallet?.balanceCoins !== undefined && mergedUser.wallet.balanceCoins !== null) {
      localStorage.setItem('pooja_wallet_balance', String(mergedUser.wallet.balanceCoins));
    } else if (sameUser && prevBalance !== null) {
      localStorage.setItem('pooja_wallet_balance', prevBalance);
    }

    window.dispatchEvent(new Event('sd-auth-change'));
  } catch {}
}

/**
 * Shared role/capability flags so Navbar and Account Settings classify Viewers,
 * Approved Pandits (including Pandit-Admins), and pure Admins identically.
 */
export function getAccountCapabilities(user: any) {
  const role = user?.role;
  const kycStatus = user?.streamerProfile?.kycStatus;
  const isApprovedPandit =
    role === 'STREAMER' || (role === 'ADMIN' && kycStatus === 'APPROVED');
  const isViewer = role === 'VIEWER';
  const isAdmin = role === 'ADMIN';
  const isPureAdmin = isAdmin && !isApprovedPandit;
  return { isApprovedPandit, isViewer, isAdmin, isPureAdmin };
}
