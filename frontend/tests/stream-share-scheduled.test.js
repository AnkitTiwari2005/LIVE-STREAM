// Guard: scheduled-stream share messages (pooja name, pandit, IST date/time), back-compat, Share control wiring.
const ts = require('typescript');
const fs = require('fs');
const path = require('path');
const os = require('os');

const root = path.join(__dirname, '..', 'src');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-share2-'));
const js = ts.transpileModule(fs.readFileSync(path.join(root, 'lib', 'stream-share.ts'), 'utf8'), {
  compilerOptions: { module: 'commonjs', target: 'es2020' },
}).outputText;
fs.writeFileSync(path.join(tmp, 'stream-share.js'), js);
const m = require(path.join(tmp, 'stream-share.js'));

let fail = 0;
const ok = (c, msg) => { if (!c) { fail++; console.error('FAIL', msg); } else console.log('PASS', msg); };
const dec = (u) => decodeURIComponent(u.split('text=')[1]);
const url = 'https://paramdarshan.com/stream/abc-123/';
const at = '2026-11-25T18:13:00Z'; // 11:43 PM IST

// --- IST formatting is independent of the machine time zone
for (const tz of ['UTC', 'America/Los_Angeles', 'Asia/Kolkata']) {
  const out = require('child_process').execFileSync(process.execPath, ['-e',
    `const m=require(${JSON.stringify(path.join(tmp, 'stream-share.js'))});console.log(JSON.stringify([m.formatScheduledDateAndTime(${JSON.stringify(at)},'en'),m.formatScheduledDateAndTime(${JSON.stringify(at)},'hi')]))`],
    { env: { ...process.env, TZ: tz } }).toString().trim();
  ok(out === JSON.stringify([{ date: 'Wed, 25 Nov 2026', time: '11:43 PM IST' }, { date: '25 नव॰ 2026', time: 'रात 11:43 बजे IST' }]), `IST date/time is identical under TZ=${tz}`);
}
ok(m.formatScheduledDateAndTime('2026-11-25T06:30:00Z', 'en').time === '12:00 PM IST', 'noon IST renders 12:00 PM');
ok(m.formatScheduledDateAndTime('2026-11-25T18:30:00Z', 'en').time === '12:00 AM IST' && m.formatScheduledDateAndTime('2026-11-25T18:30:00Z', 'en').date.startsWith('Thu'), 'midnight IST renders 12:00 AM on the next IST day');
ok(m.formatScheduledDateAndTime('2026-09-05T10:00:00Z', 'en').date === 'Sat, 5 Sep 2026', 'September is "Sep" (not "Sept") like every other month');
ok(m.formatScheduledDateAndTime(null, 'en') === null && m.formatScheduledDateAndTime('nonsense', 'hi') === null, 'missing/invalid schedule returns null');

// --- scheduled public message
const en = dec(m.buildPublicWhatsAppShareUrl('Ganga Aarti', url, 'en', false, { panditName: 'Rohit Tiwari', scheduledAt: at }));
ok(en.includes('upcoming') && en.includes('Pooja: Ganga Aarti') && en.includes('Pandit Ji: Rohit Tiwari') && en.includes('Date: Wed, 25 Nov 2026') && en.includes('Timings: 11:43 PM IST') && en.includes(url), 'EN scheduled message has pooja, pandit, date, timings (IST) and link');
const hi = dec(m.buildPublicWhatsAppShareUrl('गंगा आरती', url, 'hi', false, { panditName: 'रोहित तिवारी', scheduledAt: at }));
ok(hi.includes('पूजा: गंगा आरती') && hi.includes('पंडित जी: रोहित तिवारी') && hi.includes('तिथि: 25 नव॰ 2026') && hi.includes('समय: रात 11:43 बजे IST') && hi.includes(url), 'HI scheduled message has pooja, pandit, date, time (IST) and link');
const noPandit = dec(m.buildPublicWhatsAppShareUrl('Ganga Aarti', url, 'en', false, { scheduledAt: at }));
ok(!noPandit.includes('Pandit Ji:') && noPandit.includes('Timings:'), 'pandit line is omitted when the name is unknown');

// --- back-compat: no meta / live => original wording
const oldOff = dec(m.buildPublicWhatsAppShareUrl('Ganga Aarti', url, 'en', false));
ok(oldOff === `🙏 Namaste! Join our upcoming live Vedic Pooja & Darshan on Param Darshan:\n*Ganga Aarti*\n\n🔗 Join Link: ${url}\n\nHar Har Mahadev!`, '4-arg off-air output is byte-identical to the original');
const oldLive = dec(m.buildPublicWhatsAppShareUrl('Ganga Aarti', url, 'en', true));
ok(oldLive === `🙏 Namaste! Join our live Vedic Pooja & Darshan on Param Darshan right now:\n*Ganga Aarti*\n\n🔗 Watch Live: ${url}\n\nHar Har Mahadev!`, '4-arg live output is byte-identical to the original');
const liveMeta = dec(m.buildPublicWhatsAppShareUrl('Ganga Aarti', url, 'en', true, { panditName: 'Rohit Tiwari', scheduledAt: at }));
ok(liveMeta.includes('right now') && liveMeta.includes('Pandit Ji: Rohit Tiwari') && !liveMeta.includes('Timings:'), 'live message adds the pandit but never a schedule');

// --- private
const pOld = dec(m.buildPrivateWhatsAppShareUrl('Havan', 'https://p/join/x', 'en'));
ok(pOld === '🙏 Namaste! You are invited to attend our private live Pooja session:\n*Havan*\n\n🔗 Join Link: https://p/join/x\n\nPlease join on time. Har Har Mahadev!', 'private invite without meta is byte-identical to the original EN text');
const pNew = dec(m.buildPrivateWhatsAppShareUrl('Havan', 'https://p/join/x', 'hi', { panditName: 'रोहित', scheduledAt: at }));
ok(pNew.includes('रोहित') && pNew.includes('रात 11:43 बजे IST') && pNew.includes('https://p/join/x'), 'private HI invite includes pandit + IST time + link');

// --- wiring
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');
const streams = read('app', 'studio', 'streams', 'page.tsx');
ok(/StreamSharePopover[\s\S]{0,400}isPrivate=\{st\.visibility === 'PRIVATE'\}/.test(streams) && /st\.status === 'SCHEDULED' \|\| st\.status === 'LIVE'/.test(streams), 'My Broadcasts shows Share only on SCHEDULED/LIVE cards and handles PRIVATE');
ok(/StreamSharePopover/.test(read('app', 'schedule', 'page.tsx')), 'Schedule page has Share');
const pandit = read('app', 'pandit', '[id]', 'PanditProfileClient.tsx');
ok(/u\.fromApi && \(\s*<StreamSharePopover/.test(pandit) && /fromApi: true/.test(pandit), 'Pandit profile shares real streams only (curated placeholder cards have no stream page)');
const pop = read('components', 'StreamSharePopover.tsx');
ok(/api\/\/?whatsapp|api\.whatsapp\.com/.test(read('lib', 'stream-share.ts')) && /rel="noopener noreferrer"/.test(pop) && /target="_blank"/.test(pop), 'WhatsApp link opens in a new tab with noopener');
ok(/JSON\.stringify\(\{ streamId \}\)/.test(pop) && !/password/.test(pop.split('apiFetch')[1].slice(0, 200)), 'private share re-uses the existing link (streamId only, no new password logic)');
ok(/hasPassword/.test(pop), 'password-protected private links tell the pandit to send the password separately');
ok(!/absolute/.test(pop.split('data-testid="stream-share-tray"')[0].slice(-200)), 'share tray is inline (cannot be clipped by overflow-hidden cards)');
ok(/scheduledAt=\{scheduledAt\}/.test(read('app', 'studio', '[id]', 'StudioClient.tsx')) || /scheduledAt: \(stream as any\)\?\.scheduledAt/.test(read('app', 'studio', '[id]', 'StudioClient.tsx')), 'Studio share passes scheduledAt');
const watch = read('app', 'stream', '[id]', 'StreamPlayerClient.tsx');
ok(/buildPublicWhatsAppShareUrl/.test(watch) && /buildPublicShareText/.test(watch), 'Stream watch/scheduled page shares scheduled details + WhatsApp link');
const backendPrivateLinks = fs.readFileSync(path.join(__dirname, '..', '..', 'backend', 'src', 'modules', 'private-links', 'private-links.service.ts'), 'utf8');
ok(/dp\.month === 'Sept' \? 'Sep' : dp\.month/.test(backendPrivateLinks), 'backend private-links service also normalizes en-GB Sept -> Sep');

try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
if (fail) { console.error(`${fail} assertion(s) failed`); process.exit(1); }
console.log('OK stream share scheduled guard');
