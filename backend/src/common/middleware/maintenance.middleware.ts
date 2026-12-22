import { isMaintenanceModeEnabled } from '../config/maintenance.config';

const READ_METHODS = new Set(['GET', 'HEAD']);
const EXACT_READ_PASSTHROUGH_PATHS = new Set([
  '/api/v1/health/live',
  '/robots.txt',
  '/favicon.ico',
  '/logo.webp',
]);
const EXACT_WEBHOOK_POST_PATHS = new Set([
  '/api/v1/payments/webhook',
  '/api/v1/webhooks/livekit',
]);

export const MAINTENANCE_RETRY_AFTER_SECONDS = '86400';

/** Normalize request path (strip query string and trailing slash except root). */
export function normalizeMaintenancePath(rawPath: string | undefined): string {
  const pathOnly = String(rawPath || '/').split('?')[0] || '/';
  if (pathOnly.length > 1) {
    return pathOnly.replace(/\/+$/, '') || '/';
  }
  return pathOnly;
}

/**
 * Determines whether a request should bypass maintenance mode:
 * - Liveness probe (`/api/v1/health/live`) so Passenger / uptime probes do not loop-restart
 * - Cryptographically verified external webhooks (Razorpay & LiveKit)
 * - `/robots.txt` so search engines keep crawling and observing the temporary 503 status
 * - `/.well-known/*` for SSL/ACME verification
 * - `/favicon.ico` and `/logo.webp` for the maintenance page itself
 */
export function isMaintenancePassthrough(methodRaw: string | undefined, rawPath: string | undefined): boolean {
  const method = String(methodRaw || 'GET').toUpperCase();
  const normalizedPath = normalizeMaintenancePath(rawPath);

  if (READ_METHODS.has(method)) {
    if (EXACT_READ_PASSTHROUGH_PATHS.has(normalizedPath)) return true;
    if (normalizedPath === '/.well-known' || normalizedPath.startsWith('/.well-known/')) return true;
    return false;
  }

  if (method === 'POST' && EXACT_WEBHOOK_POST_PATHS.has(normalizedPath)) {
    return true;
  }

  return false;
}

/** Decide whether the caller expects a JSON 503 payload instead of the maintenance HTML page. */
export function shouldServeMaintenanceJson(rawPath: string | undefined, headers: Record<string, any> = {}): boolean {
  const normalizedPath = normalizeMaintenancePath(rawPath);
  if (
    normalizedPath === '/api' ||
    normalizedPath.startsWith('/api/') ||
    normalizedPath === '/socket.io' ||
    normalizedPath.startsWith('/socket.io/')
  ) {
    return true;
  }

  const accept = String(headers.accept || '').toLowerCase();
  const requestedWith = String(headers['x-requested-with'] || '').toLowerCase();
  if (requestedWith === 'xmlhttprequest') return true;
  if (accept.includes('application/json') && !accept.includes('text/html') && !accept.includes('*/*')) {
    return true;
  }
  return false;
}

/** Self-contained CSP-safe bilingual EN + HI HTML page matching Param Darshan's Surya Day theme. */
export function renderMaintenanceHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, nofollow" />
  <title>Temporarily Paused for Maintenance | Param Darshan</title>
  <link rel="icon" href="/favicon.ico" />
  <style>
    :root {
      color-scheme: light;
      --bg: #fbf8f8;
      --card: #ffffff;
      --ink: #1c1414;
      --muted: #665858;
      --crimson: #e70d1b;
      --amber: #b45309;
      --amber-bg: #fef3c7;
      --border: #f0dede;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      background-color: var(--bg);
      background-image:
        radial-gradient(circle at top left, rgba(180, 83, 9, 0.08), transparent 45%),
        radial-gradient(circle at bottom right, rgba(231, 13, 27, 0.06), transparent 45%);
      color: var(--ink);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans Devanagari", Arial, sans-serif;
      line-height: 1.6;
    }
    .card {
      width: 100%;
      max-width: 620px;
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 20px;
      padding: 36px 28px;
      box-shadow: 0 20px 50px rgba(28, 20, 20, 0.07);
      text-align: center;
    }
    .brand {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
      margin-bottom: 18px;
    }
    .brand img {
      width: 68px;
      height: 68px;
      border-radius: 16px;
      object-fit: cover;
      border: 1px solid var(--border);
      background: #fff9f5;
    }
    .brand-name {
      font-size: 20px;
      font-weight: 700;
      letter-spacing: 0.02em;
      color: var(--ink);
    }
    .brand-sub {
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: var(--amber);
    }
    .badge {
      display: inline-block;
      margin: 4px 0 18px;
      padding: 6px 14px;
      border-radius: 999px;
      background: var(--amber-bg);
      color: var(--amber);
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.04em;
    }
    h1 {
      margin: 0 0 10px;
      font-size: 24px;
      line-height: 1.3;
      color: var(--ink);
    }
    .hi-heading {
      margin: 0 0 14px;
      font-size: 18px;
      font-weight: 600;
      color: var(--crimson);
    }
    p {
      margin: 0 0 12px;
      color: var(--muted);
      font-size: 15px;
    }
    .safe-box {
      margin: 20px 0 24px;
      padding: 16px 18px;
      border-radius: 14px;
      background: #fdf9f6;
      border: 1px solid #f2e2d5;
      color: var(--ink);
      font-size: 14px;
      text-align: left;
    }
    .safe-box strong {
      display: block;
      margin-bottom: 6px;
      color: var(--amber);
    }
    .safe-box-hi {
      margin-top: 6px;
    }
    .btn {
      display: inline-block;
      padding: 11px 22px;
      border-radius: 999px;
      background: var(--crimson);
      color: #ffffff;
      text-decoration: none;
      font-size: 14px;
      font-weight: 600;
    }
    .support {
      margin-top: 24px;
      padding-top: 18px;
      border-top: 1px solid var(--border);
      font-size: 13px;
      color: var(--muted);
    }
    .support a,
    .nowrap {
      color: var(--ink);
      white-space: nowrap;
    }
    .support a {
      text-decoration: underline;
    }
    @media (max-width: 480px) {
      .card { padding: 28px 18px; }
      h1 { font-size: 21px; }
    }
  </style>
</head>
<body>
  <main class="card">
    <div class="brand">
      <img src="/logo.webp" alt="Param Darshan Logo" width="68" height="68" />
      <div class="brand-name">Param Darshan · परम दर्शन</div>
      <div class="brand-sub">Sacred Darshan Network</div>
    </div>

    <div class="badge">Temporary Maintenance · अस्थायी रखरखाव</div>

    <h1>Sacred Darshan Services Are Temporarily Paused</h1>
    <div class="hi-heading" lang="hi">परम दर्शन सेवाएँ अस्थायी रूप से रोकी गई हैं</div>

    <p>
      Param Darshan (<strong>paramdarshan.com</strong>) is currently offline for scheduled maintenance and upgrades.
      We will return shortly.
    </p>
    <p lang="hi">
      परम दर्शन वेबसाइट पर आवश्यक सुधार एवं रखरखाव कार्य चल रहा है। हम शीघ्र ही पुनः उपलब्ध होंगे।
    </p>

    <div class="safe-box">
      <strong>Your Account &amp; Data Are Safe · आपका खाता व विवरण सुरक्षित हैं</strong>
      All devotee and Acharya accounts, Sacred Coins wallet balances, pooja bookings, and records remain completely intact.
      <div class="safe-box-hi" lang="hi">
        सभी भक्तों एवं आचार्यों के खाते, सेक्रेड कॉइन्स वॉलेट बैलेंस, पूजा बुकिंग और डेटा पूरी तरह सुरक्षित हैं।
      </div>
    </div>

    <a class="btn" href="/">Check Again · पुनः प्रयास करें</a>

    <div class="support">
      Need urgent assistance? Contact us at
      <a href="mailto:paramdarshan.com@gmail.com">paramdarshan.com@gmail.com</a>
      · <span class="nowrap">Helpline: <a href="tel:+919212283098">+91-92122-83098</a></span>
      · <span class="nowrap">WhatsApp: +91-96708-42038</span>
    </div>
  </main>
</body>
</html>`;
}

/**
 * Sets strict non-caching and SEO protection headers on every 503 maintenance response
 * so Hostinger hcdn / Apache mod_expires never caches the pause screen or drops indexed URLs.
 */
export function applyMaintenanceHeaders(res: any): void {
  res.setHeader('Retry-After', MAINTENANCE_RETRY_AFTER_SECONDS);
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
  res.setHeader('Surrogate-Control', 'no-store');
  res.setHeader('CDN-Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
}

/**
 * Express middleware returning HTTP 503 Service Unavailable across all non-passthrough routes
 * whenever temporary maintenance mode is enabled.
 */
export function createMaintenanceMiddleware(envOverride?: NodeJS.ProcessEnv) {
  return (req: any, res: any, next: any) => {
    const active = envOverride ? isMaintenanceModeEnabled(envOverride) : isMaintenanceModeEnabled();
    if (!active) {
      return next();
    }

    if (isMaintenancePassthrough(req.method, req.path)) {
      return next();
    }

    applyMaintenanceHeaders(res);

    if (shouldServeMaintenanceJson(req.path, req.headers)) {
      return res.status(503).json({
        statusCode: 503,
        error: 'Service Unavailable',
        maintenance: true,
        message: 'Param Darshan is temporarily offline for maintenance. Please try again later.',
      });
    }

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(503).send(renderMaintenanceHtml());
  };
}
