export interface PanditShellMetaOptions {
  siteOrigin: string;
  slug: string;
  name: string;
  specialties?: string[];
  bio?: string;
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildPanditDescription(opts: PanditShellMetaOptions): string {
  const cleanBio = (opts.bio || '').replace(/\s+/g, ' ').trim();
  const specs = Array.isArray(opts.specialties) ? opts.specialties.filter(Boolean).slice(0, 3) : [];
  const base = cleanBio
    ? `${opts.name} — Verified Vedic Pandit on Param Darshan. ${cleanBio}`
    : specs.length > 0
    ? `${opts.name} — Verified Vedic Pandit on Param Darshan specializing in ${specs.join(', ')}.`
    : `${opts.name} — KYC-verified Vedic Pandit and spiritual guide on Param Darshan.`;
  return base.length > 158 ? `${base.slice(0, 155).trimEnd()}...` : base;
}

/**
 * Rewrites <head> SEO / OpenGraph / Twitter metadata inside the prebuilt `/pandit/rohit-tiwari/index.html`
 * shell so dynamic `/pandit/<new-slug>/` profile URLs carry their own title, canonical URL, and
 * WhatsApp/social preview cards instead of impersonating the template profile.
 * Leaves `<body>` and Next.js hydration payloads untouched.
 */
export function rewritePanditShellHtml(html: string, opts: PanditShellMetaOptions): string {
  const headCloseIdx = html.indexOf('</head>');
  if (headCloseIdx === -1) return html;

  const cleanOrigin = (opts.siteOrigin || 'https://paramdarshan.com').replace(/\/+$/, '');
  const canonicalUrl = `${cleanOrigin}/pandit/${encodeURIComponent(opts.slug)}/`;
  const pageTitle = `${opts.name} — Verified Vedic Pandit | Param Darshan`;
  const pageDesc = buildPanditDescription(opts);

  const safeTitle = escapeHtmlAttr(pageTitle);
  const safeDesc = escapeHtmlAttr(pageDesc);
  const safeCanonical = escapeHtmlAttr(canonicalUrl);

  let head = html.slice(0, headCloseIdx);
  head = head
    .replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${safeTitle}</title>`)
    .replace(
      /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
      () => `<meta name="description" content="${safeDesc}"/>`,
    )
    .replace(
      /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
      () => `<link rel="canonical" href="${safeCanonical}"/>`,
    )
    .replace(
      /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
      () => `<meta property="og:title" content="${safeTitle}"/>`,
    )
    .replace(
      /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
      () => `<meta property="og:description" content="${safeDesc}"/>`,
    )
    .replace(
      /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
      () => `<meta property="og:url" content="${safeCanonical}"/>`,
    )
    .replace(
      /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
      () => `<meta name="twitter:title" content="${safeTitle}"/>`,
    )
    .replace(
      /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
      () => `<meta name="twitter:description" content="${safeDesc}"/>`,
    );

  return head + html.slice(headCloseIdx);
}
