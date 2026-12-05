// Regression guard: public studio share button, WhatsApp link, URL formatting & mobile-safe popover.
const ts = require('typescript');
const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert');

const shareTsPath = path.join(__dirname, '..', 'src', 'lib', 'stream-share.ts');
const studioPath = path.join(__dirname, '..', 'src', 'app', 'studio', '[id]', 'StudioClient.tsx');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-share-'));
const jsCode = ts.transpileModule(fs.readFileSync(shareTsPath, 'utf8'), {
  compilerOptions: { module: 'commonjs', target: 'es2020' },
}).outputText;
const jsFile = path.join(tmp, 'stream-share.js');
fs.writeFileSync(jsFile, jsCode);
const { getPublicStreamUrl, buildPublicWhatsAppShareUrl } = require(jsFile);

let fail = 0;
const ok = (c, m) => {
  if (!c) {
    fail++;
    console.error('FAIL', m);
  } else {
    console.log('PASS', m);
  }
};

// 1. Canonical public stream URL format with trailingSlash: true
ok(
  getPublicStreamUrl('abc-123', 'https://paramdarshan.com/') === 'https://paramdarshan.com/stream/abc-123/',
  'getPublicStreamUrl strips trailing origin slash and keeps /stream/<id>/',
);
ok(
  getPublicStreamUrl('room 1', 'https://paramdarshan.com') === 'https://paramdarshan.com/stream/room%201/',
  'getPublicStreamUrl URI-encodes stream id',
);

// 2. Bilingual WhatsApp share URLs (EN & HI, Live vs Preview)
const url = 'https://paramdarshan.com/stream/abc-123/';
const waEnLive = buildPublicWhatsAppShareUrl('Evening Ganga Aarti', url, 'en', true);
ok(waEnLive.startsWith('https://api.whatsapp.com/send?text='), 'EN live WhatsApp share uses api.whatsapp.com');
ok(
  decodeURIComponent(waEnLive.split('text=')[1]).includes('Evening Ganga Aarti') &&
    decodeURIComponent(waEnLive.split('text=')[1]).includes(url) &&
    decodeURIComponent(waEnLive.split('text=')[1]).includes('right now'),
  'EN live WhatsApp text includes stream title, link, and live wording',
);

const waEnPreview = buildPublicWhatsAppShareUrl('Morning Rudrabhishek', url, 'en', false);
ok(
  decodeURIComponent(waEnPreview.split('text=')[1]).includes('upcoming'),
  'EN preview WhatsApp text uses upcoming wording when off-air',
);

const waHiLive = buildPublicWhatsAppShareUrl('गंगा आरती', url, 'hi', true);
ok(/[ऀ-ॿ]/.test(decodeURIComponent(waHiLive.split('text=')[1])), 'HI live WhatsApp text uses Devanagari copy');

// 3. StudioClient guards: non-PRIVATE non-ENDED public stream trigger + popover + accessible green-700
const studioSrc = fs.readFileSync(studioPath, 'utf8');
ok(
  /stream && stream\.visibility !== 'PRIVATE' && streamId && streamId !== 'demo' && stream\.status !== 'ENDED'/.test(studioSrc),
  'StudioClient gates Share Link to loaded non-PRIVATE non-ENDED public streams in both preview and live states',
);
ok(
  studioSrc.includes('data-testid="public-share-btn"') &&
    studioSrc.includes('data-testid="public-share-panel"') &&
    studioSrc.includes('data-testid="public-whatsapp-share-link"') &&
    studioSrc.includes('data-testid="public-copy-link-btn"'),
  'StudioClient exposes Share Link trigger, popover, WhatsApp anchor, and Copy Link button',
);
ok(
  /className="sm:relative" ref=\{sharePopoverRef\}/.test(studioSrc) &&
    /absolute left-3 right-3 sm:left-auto sm:right-0/.test(studioSrc),
  'Share popover anchors inside header on mobile (<640px) and under button on desktop (>=640px)',
);
ok(
  /setShowSharePanel\(false\)/.test(studioSrc) && /setShowViewersPanel\(false\)/.test(studioSrc),
  'Viewers and Share Link popovers close each other cleanly',
);
ok(
  !/bg-emerald-800/.test(studioSrc),
  'Share Link active state stays on theme.css white-text allowlisted bg-emerald-700 (not bg-emerald-800)',
);

try {
  fs.rmSync(tmp, { recursive: true, force: true });
} catch {}

assert.strictEqual(fail, 0, `${fail} assertion(s) failed`);
console.log('OK studio public share guard');
