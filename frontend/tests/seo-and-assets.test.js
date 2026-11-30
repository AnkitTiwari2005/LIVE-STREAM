// Cross-platform SEO, broken-link, alt-text, and static-asset regression suite.
// Source mode: node frontend/tests/seo-and-assets.test.js
// HTML mode:   node frontend/tests/seo-and-assets.test.js out   (or ../backend/public/client)
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const frontendDir = path.resolve(__dirname, '..');
const repoRoot = path.resolve(frontendDir, '..');
const srcDir = path.join(frontendDir, 'src');
const publicDir = path.join(frontendDir, 'public');

let passed = 0;
let failed = 0;
function check(cond, msg) {
  if (cond) {
    passed++;
  } else {
    failed++;
    console.error('FAIL:', msg);
  }
}

function walk(dir, filterFn) {
  let out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.next', '.git', 'out', 'dist'].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out = out.concat(walk(full, filterFn));
    else if (!filterFn || filterFn(full)) out.push(full);
  }
  return out;
}

// 1. TSX <img> / <Image> alt check + decorative <svg> accessibility check
const tsxFiles = walk(srcDir, (f) => /\.(tsx|jsx)$/.test(f));
for (const file of tsxFiles) {
  const rel = path.relative(repoRoot, file).replace(/\\/g, '/');
  const code = fs.readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  function visit(node) {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(sf);
      if (tag === 'img' || tag === 'Image') {
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        const altAttr = node.attributes.properties.find(
          (p) => ts.isJsxAttribute(p) && p.name.getText(sf) === 'alt',
        );
        check(Boolean(altAttr), `${rel}:${line} <${tag}> missing alt attribute`);
        if (altAttr && altAttr.initializer && ts.isStringLiteral(altAttr.initializer)) {
          check(altAttr.initializer.text.trim().length > 0, `${rel}:${line} <${tag}> has empty alt=""`);
        }
      }
      if (tag === 'svg') {
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        const hasAriaHidden = node.attributes.properties.some(
          (p) => ts.isJsxAttribute(p) && p.name.getText(sf) === 'aria-hidden',
        );
        const hasAriaLabel = node.attributes.properties.some(
          (p) => ts.isJsxAttribute(p) && p.name.getText(sf) === 'aria-label',
        );
        check(hasAriaHidden || hasAriaLabel, `${rel}:${line} <svg> lacks aria-hidden or aria-label`);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
}

// 2. Public SEO / icon / OG files and code/seed asset references
for (const requiredPublic of ['favicon.ico', 'og-image.png', 'logo.png', 'logo.webp', 'robots.txt', 'sitemap.xml', 'llms.txt']) {
  check(
    fs.existsSync(path.join(publicDir, requiredPublic)),
    `frontend/public/${requiredPublic} exists`,
  );
}

const refScanFiles = [
  ...walk(srcDir, (f) => /\.(ts|tsx|css|json)$/.test(f)),
  ...walk(path.join(repoRoot, 'backend', 'prisma'), (f) => /\.ts$/.test(f)),
];
for (const file of refScanFiles) {
  const rel = path.relative(repoRoot, file).replace(/\\/g, '/');
  const txt = fs.readFileSync(file, 'utf8');
  for (const re of [
    /['"`](\/(?:images|fonts)\/[^'"`\s)$]+)['"`]/g,
    /['"`](\/(?:logo|favicon|og-image)\.[a-z0-9]+)['"`]/gi,
  ]) {
    let m;
    while ((m = re.exec(txt)) !== null) {
      const cleanRef = m[1].split(/[?#]/)[0];
      check(
        fs.existsSync(path.join(publicDir, cleanRef.replace(/^\/+/, ''))),
        `${rel} references missing public asset ${cleanRef}`,
      );
    }
  }
}

// 3. README local image & relative file link integrity
const readmePath = path.join(repoRoot, 'README.md');
if (fs.existsSync(readmePath)) {
  const readme = fs.readFileSync(readmePath, 'utf8');
  for (const m of readme.matchAll(/<img[^>]+src=["']([^"']+)["'][^>]*>/gi)) {
    const src = m[1];
    if (!/^https?:\/\//i.test(src)) {
      check(fs.existsSync(path.join(repoRoot, src)), `README.md <img> missing target: ${src}`);
    }
  }
  for (const m of readme.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/g)) {
    const target = m[1].split(/\s+/)[0];
    if (!/^(https?:|mailto:|#)/i.test(target)) {
      check(
        fs.existsSync(path.join(repoRoot, target.split('#')[0])),
        `README.md link missing target: ${target}`,
      );
    }
  }
}

// 4. Static robots.txt & sitemap/llms sanity
const robotsTxt = fs.readFileSync(path.join(publicDir, 'robots.txt'), 'utf8');
check(!/Sitemap:.*llms\.txt/i.test(robotsTxt), 'frontend/public/robots.txt does not declare llms.txt as XML Sitemap');
check(!/Disallow:\s*\/login\//i.test(robotsTxt), 'frontend/public/robots.txt leaves /login/ crawlable');
check(!/Disallow:\s*\/wallet\//i.test(robotsTxt), 'frontend/public/robots.txt leaves /wallet/ crawlable');

// 5. Optional built-HTML verification mode (passes output dir e.g. `out` or `../backend/public/client`)
const htmlArg = process.argv[2];
if (htmlArg) {
  const htmlRoot = path.resolve(frontendDir, htmlArg);
  check(fs.existsSync(htmlRoot), `HTML audit target exists: ${htmlRoot}`);
  const htmlFiles = walk(htmlRoot, (f) => f.endsWith('.html')).sort();
  check(htmlFiles.length > 0, `Built HTML files found (${htmlFiles.length})`);

  const decodeHtml = (s) =>
    s
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#x27;|&#39;/g, "'");

  for (const hf of htmlFiles) {
    const relHtml = '/' + path.relative(htmlRoot, hf).replace(/\\/g, '/');
    const route = relHtml === '/index.html' ? '/' : relHtml.replace(/\/index\.html$/, '/');
    const is404 = route === '/404.html' || route === '/404/';
    const html = fs.readFileSync(hf, 'utf8');
    const head = (html.match(/<head[^>]*>([\s\S]*?)<\/head>/i) || ['', ''])[1];

    const titles = [...html.matchAll(/<title[^>]*>([\s\S]*?)<\/title>/gi)].map((m) => decodeHtml(m[1].trim()));
    check(titles.length === 1, `${route} must have exactly 1 <title>, found ${titles.length}`);
    if (titles[0]) {
      check(!/\|\s*Param Darshan\s*\|\s*Param Darshan/i.test(titles[0]), `${route} has doubled branding in <title>`);
    }

    const metas = [...head.matchAll(/<meta\s+([^>]*?)\/?>/gi)].map((m) => {
      const attrs = {};
      for (const a of m[1].matchAll(/([a-zA-Z0-9_:-]+)\s*=\s*"([^"]*)"/g)) {
        attrs[a[1].toLowerCase()] = decodeHtml(a[2]);
      }
      return attrs;
    });

    const desc = metas.find((m) => m.name === 'description')?.content || '';
    const robots = metas.find((m) => m.name === 'robots')?.content || '';
    const isNoindex = is404 || /noindex/i.test(robots);
    const canonical = (head.match(/<link[^>]*rel="canonical"[^>]*href="([^"]*)"/i) ||
      head.match(/<link[^>]*href="([^"]*)"[^>]*rel="canonical"/i) || ['', ''])[1];

    check(desc.length >= 50 && desc.length <= 160, `${route} meta description length (${desc.length}) must be 50..160`);

    if (isNoindex) {
      check(!canonical, `${route} (noindex/404) must NOT emit <link rel="canonical"> (found ${canonical})`);
    } else {
      const expectedCanon = `https://paramdarshan.com${route}`;
      check(canonical === expectedCanon, `${route} canonical expected ${expectedCanon}, got ${canonical || 'NONE'}`);
      const ogUrl = metas.find((m) => m.property === 'og:url')?.content || '';
      const expectedOgUrl = route === '/' ? 'https://paramdarshan.com' : expectedCanon;
      check(ogUrl === expectedCanon || ogUrl === expectedOgUrl, `${route} og:url (${ogUrl}) mismatch`);
    }

    const ogTitle = metas.find((m) => m.property === 'og:title')?.content || '';
    const ogImg = metas.find((m) => m.property === 'og:image')?.content || '';
    const twTitle = metas.find((m) => m.name === 'twitter:title')?.content || '';
    const twImg = metas.find((m) => m.name === 'twitter:image')?.content || '';

    check(Boolean(ogTitle), `${route} missing og:title`);
    check(ogImg.endsWith('/og-image.png'), `${route} missing/invalid og:image (${ogImg})`);
    check(Boolean(twTitle), `${route} missing twitter:title`);
    check(twImg.endsWith('/og-image.png'), `${route} missing/invalid twitter:image (${twImg})`);

    // Validate JSON-LD scripts parse cleanly
    for (const jm of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
      let jsonOk = false;
      try { JSON.parse(jm[1]); jsonOk = true; } catch {}
      check(jsonOk, `${route} contains invalid JSON-LD script`);
    }

    // Verify semantic <h1> on SSR-rendered public & auth routes
    const ssrH1Routes = new Set([
      '/', '/about/', '/pooja/', '/schedule/', '/kundli/', '/faq/', '/contact/',
      '/terms/', '/privacy/', '/refund/', '/grievance/', '/pandit-guidelines/',
      '/login/', '/register/', '/forgot-password/', '/reset-password/', '/404.html', '/404/',
    ]);
    if (ssrH1Routes.has(route)) {
      check(/<h1\b/i.test(html), `${route} static HTML missing semantic <h1> heading`);
    }

    // Built HTML <img> alt & local links check
    for (const m of html.matchAll(/<img\b([^>]*)>/gi)) {
      const altM = m[1].match(/\balt="([^"]*)"/i);
      check(Boolean(altM && altM[1].trim().length > 0), `${route} HTML <img> missing alt: ${m[0].slice(0, 120)}`);
    }
    for (const m of html.matchAll(/<(a|img|link|script|source|video)\b([^>]*)>/gi)) {
      const tag = m[1].toLowerCase();
      for (const attr of ['href', 'src', 'poster']) {
        const am = m[2].match(new RegExp(`\\b${attr}="([^"]*)"`, 'i'));
        if (!am) continue;
        const val = decodeHtml(am[1]);
        if (!val || /^(mailto:|tel:|data:|blob:|javascript:|https?:|#)/.test(val)) continue;
        const rawPath = val.split('#')[0].split('?')[0];
        let dec = rawPath;
        try { dec = decodeURIComponent(rawPath); } catch {}
        const clean = dec.replace(/\/+$/, '');
        const ok =
          (dec === '/' && fs.existsSync(path.join(htmlRoot, 'index.html'))) ||
          (fs.existsSync(path.join(htmlRoot, dec)) && fs.statSync(path.join(htmlRoot, dec)).isFile()) ||
          (clean && fs.existsSync(path.join(htmlRoot, clean, 'index.html'))) ||
          /^\/(stream|studio|join|pandit)\/[^/]+\/?$/.test(dec) ||
          dec.startsWith('/api/v1/') ||
          ['/sitemap.xml', '/robots.txt', '/llms.txt'].includes(dec);
        check(ok, `${route} broken local ref <${tag} ${attr}="${val}">`);
        if (tag === 'a' && rawPath !== '/' && !rawPath.endsWith('/') && !/\.[a-z0-9]+$/i.test(rawPath) && !rawPath.startsWith('/api/')) {
          check(false, `${route} internal <a> missing trailing slash: ${val}`);
        }
      }
    }
  }
}

if (failed > 0) {
  console.error(`\nFAILED: ${failed} SEO/asset check(s) failed (${passed} passed).`);
  process.exit(1);
}
console.log(`SEO & Asset Gate: OK (${passed} checks passed${htmlArg ? `, audited ${htmlArg}` : ''})`);
