// Regression guard: the pending-video-request effect in StudioClient must never emit socket events
// (video:requests:list reply -> new array -> effect re-runs -> endless loop), and must fetch at most once per request set.
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../src/app/studio/[id]/StudioClient.tsx'), 'utf8');
const theme = fs.readFileSync(path.join(__dirname, '../src/app/theme.css'), 'utf8');
let fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.error('FAIL', m); } else console.log('PASS', m); };

const start = src.indexOf('for (const r of videoRequests)');
const end = src.indexOf('}, [videoRequests]);', start);
ok(start > 0 && end > start, 'pending-request effect found');
const effect = src.slice(start, end);
ok(!/refreshViewers\s*\(/.test(effect), 'effect does not call refreshViewers (socket emit) -> no loop');
ok(/fetchViewersRest\s*\(/.test(effect) && /autoFetchedReqKeyRef/.test(effect), 'effect uses REST-only fetch guarded by request-set key');
const fn = src.slice(src.indexOf('const fetchViewersRest'), src.indexOf('const autoFetchedReqKeyRef'));
ok(fn.length > 20 && !/socket\.emit/.test(fn), 'fetchViewersRest never emits on the socket');
ok(!/\.bg-amber-600[,\s)]/.test(theme.split('\n').slice(1600, 1615).join('\n')), 'theme.css white-text exceptions do not include bg-amber-600 (white on amber-600 = 3.19:1)');
const langToggle = fs.readFileSync(path.join(__dirname, '../src/components/LanguageToggle.tsx'), 'utf8');
ok(/relative z-\[45\] flex flex-col sm:flex-row/.test(src) && /player-container video-overlay relative z-0/.test(src), 'Studio header (z-[45]) and isolated player (z-0) keep Viewers popover above ConnectionBanner');
ok(!/bg-amber-600\b/.test(langToggle), 'LanguageToggle active segment uses AA contrast bg-amber-700 in light mode');
if (fail) process.exit(1);
console.log('OK studio request-loop guard');
