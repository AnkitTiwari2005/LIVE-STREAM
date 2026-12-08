// Regression guard: Kundli birth-place data + cascading selector wiring.
const ts = require('typescript');
const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert');

const dataPath = path.join(__dirname, '..', 'src', 'data', 'india-places.ts');
const selectorPath = path.join(__dirname, '..', 'src', 'components', 'BirthPlaceSelector.tsx');
const pagePath = path.join(__dirname, '..', 'src', 'app', 'kundli', 'page.tsx');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-places-'));
const js = ts.transpileModule(fs.readFileSync(dataPath, 'utf8'), {
  compilerOptions: { module: 'commonjs', target: 'es2020' },
}).outputText;
const jsFile = path.join(tmp, 'india-places.js');
fs.writeFileSync(jsFile, js);
const { INDIA_REGIONS, STATE_OUTSIDE_INDIA, PLACE_OTHER_IN_STATE, composePlaceQuery, getRegion } = require(jsFile);

let fail = 0;
const ok = (c, m) => {
  if (!c) {
    fail++;
    console.error('FAIL', m);
  } else console.log('PASS', m);
};

// 1. Region inventory
const codes = INDIA_REGIONS.map((r) => r.code);
ok(INDIA_REGIONS.length === 36, '36 regions in total');
ok(new Set(codes).size === 36, 'region codes are unique');
ok(INDIA_REGIONS.filter((r) => r.kind === 'state').length === 28, '28 states');
ok(INDIA_REGIONS.filter((r) => r.kind === 'ut').length === 8, '8 union territories');
ok(INDIA_REGIONS.every((r) => r.nameEn && /[ऀ-ॿ]/.test(r.nameHi)), 'every region has an English name and a Devanagari Hindi name');
ok(new Set(INDIA_REGIONS.map((r) => r.nameEn)).size === 36, 'English region names are unique');
for (const need of ['Uttar Pradesh', 'Maharashtra', 'Delhi', 'Ladakh', 'Puducherry', 'Lakshadweep']) {
  ok(INDIA_REGIONS.some((r) => r.nameEn === need), `region present: ${need}`);
}

// 2. Place lists
let total = 0;
let bad = [];
for (const r of INDIA_REGIONS) {
  total += r.places.length;
  const sorted = [...r.places].sort((a, b) => a.localeCompare(b, 'en'));
  if (!r.places.length || r.places.some((p, i) => p !== sorted[i]) || new Set(r.places).size !== r.places.length) bad.push(r.code);
  if (r.places.some((p) => p !== p.trim() || /[,<>\u0000-\u001f]/.test(p))) bad.push(r.code + ':chars');
}
ok(bad.length === 0, `every region has non-empty, A-Z sorted, unique, comma-free places (${bad.join(',') || 'ok'})`);
ok(total >= 1000, `at least 1000 listed places (${total})`);
ok(getRegion('UP').places.includes('Varanasi') && getRegion('UP').places.includes('Noida'), 'UP lists Varanasi and Noida');
ok(getRegion('MH').places.includes('Mumbai') && getRegion('DL').places.includes('New Delhi'), 'Mumbai and New Delhi listed');

// 3. composePlaceQuery
ok(composePlaceQuery('UP', 'Varanasi') === 'Varanasi, Uttar Pradesh, India', 'listed place -> "<Place>, <State>, India"');
ok(composePlaceQuery('UP', '') === '', 'state only -> incomplete');
ok(composePlaceQuery('', 'Varanasi') === '', 'no state -> incomplete');
ok(composePlaceQuery('UP', 'Atlantis') === '', 'unlisted place without custom sentinel -> rejected');
ok(composePlaceQuery('BR', PLACE_OTHER_IN_STATE, '  Small   Village ') === 'Small Village, Bihar, India', 'custom town in state, whitespace collapsed');
ok(composePlaceQuery('BR', PLACE_OTHER_IN_STATE, '') === '', 'other-in-state without text -> incomplete');
ok(composePlaceQuery('BR', PLACE_OTHER_IN_STATE, 'x') === '', 'other-in-state with 1 char -> incomplete');
ok(composePlaceQuery(STATE_OUTSIDE_INDIA, '', 'Kathmandu, Nepal') === 'Kathmandu, Nepal', 'outside India -> custom text only');
ok(composePlaceQuery(STATE_OUTSIDE_INDIA, '', '') === '', 'outside India without text -> incomplete');
ok(composePlaceQuery(STATE_OUTSIDE_INDIA, '', 'a') === '', 'outside India with 1 char -> incomplete');
const dirty = composePlaceQuery(STATE_OUTSIDE_INDIA, '', 'Par<b>is\u0007\n, France');
ok(!/[<>\u0000-\u001f]/.test(dirty) && dirty.length >= 2, 'control characters and < > are stripped');
const longOut = composePlaceQuery(STATE_OUTSIDE_INDIA, '', 'A'.repeat(300));
ok(longOut.length === 120, 'outside-India query capped at 120 chars');
const longIn = composePlaceQuery('TN', PLACE_OTHER_IN_STATE, 'B'.repeat(300));
ok(longIn.length <= 120 && longIn.endsWith(', Tamil Nadu, India'), 'in-state custom truncated so the suffix still fits within 120');
const longest = INDIA_REGIONS.flatMap((r) => r.places.map((p) => composePlaceQuery(r.code, p))).reduce((m, q) => Math.max(m, q.length), 0);
ok(longest > 0 && longest <= 120, `every listed place composes within the backend limit (longest ${longest})`);
ok(INDIA_REGIONS.every((r) => r.places.every((p) => composePlaceQuery(r.code, p) === `${p}, ${r.nameEn}, India`)), 'every listed place composes exactly "<Place>, <State>, India"');

// 4. Source wiring
const page = fs.readFileSync(pagePath, 'utf8');
const sel = fs.readFileSync(selectorPath, 'utf8');
ok((page.match(/<BirthPlaceSelector/g) || []).length === 3, 'Kundli page uses BirthPlaceSelector in all 3 places (Janam, Partner 1, Partner 2)');
ok(!/id="kd-place"\s+type="text"/.test(page) && !/value=\{placeA\}/.test(page) && !/value=\{placeB\}/.test(page), 'old free-text place inputs are gone');
ok(/Please select a state for birth place\./.test(page) && /कृपया जन्म राज्य चुनें।/.test(page) && /Please select a district or city\./.test(page) && /कृपया जिला या शहर चुनें।/.test(page), 'state/district validation messages EN+HI present');
ok(/Partner 1/.test(page) && /Please select a state for Partner 2 birth place\./.test(page), 'per-partner validation wording present');
ok(/bg-stone-900 border border-stone-700/.test(sel) && /grid-cols-1 sm:grid-cols-2/.test(sel), 'selector keeps theme.css-overridable input classes and responsive 2-column grid');
ok(/disabled=\{!region\}/.test(sel) && /maxLength=\{120\}/.test(sel), 'district select disabled until a state is chosen; manual input capped at 120');
ok(/data-no-translate/.test(sel), 'listed city/district options opt out of DOM auto-translation');
ok(/needCustom/.test(sel) && /Please enter the city, town, or village name\./.test(page), 'in-state custom town prompts specifically for town/village name when left empty');
const placeBlocks = page.split('<BirthPlaceSelector').slice(1);
ok(
  placeBlocks.length === 3 && placeBlocks.every((b) => /set(?:Match)?Error\(null\)/.test(b.slice(0, b.indexOf('/>')))),
  'all 3 BirthPlaceSelector handlers clear stale validation errors on edit',
);
ok((page.match(/clearFormError\(\)/g) || []).length >= 3 && (page.match(/clearMatchFormError\(\)/g) || []).length >= 6, 'date, time, and unknownTime handlers clear stale validation errors on edit');

try {
  fs.rmSync(tmp, { recursive: true, force: true });
} catch {}
assert.strictEqual(fail, 0, `${fail} assertion(s) failed`);
console.log('OK kundli places guard');
