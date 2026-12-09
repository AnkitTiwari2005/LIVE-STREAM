const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const ts = require('typescript');

const FRONTEND_DIR = path.resolve(__dirname, '..');
const SRC_DIR = path.join(FRONTEND_DIR, 'src');

// Transpile relevant TS modules to verify merge & i18n helpers at runtime
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-pandits-sync-'));
function compileFile(relPath) {
  const abs = path.join(SRC_DIR, relPath);
  const out = path.join(TMP_DIR, relPath.replace(/\.(ts|tsx)$/, '.js'));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  let source = fs.readFileSync(abs, 'utf8');
  source = source.replace(/from\s+(['"])@\/([^'"]+)\1/g, (_, q, target) => {
    const targetOut = path.join(TMP_DIR, target);
    let relImport = path.relative(path.dirname(out), targetOut).replace(/\\/g, '/');
    if (!relImport.startsWith('.')) relImport = `./${relImport}`;
    return `from ${q}${relImport}${q}`;
  });
  const transpiled = ts.transpileModule(source, {
    fileName: abs,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;
  fs.writeFileSync(out, transpiled, 'utf8');
  return out;
}

compileFile(path.join('data', 'panditSpecialties.ts'));
const curatedPath = compileFile(path.join('data', 'curatedPandits.ts'));
const { CURATED_PANDITS, mergePublicPanditsDirectory } = require(curatedPath);
const { translatePanditSpecialty, buildPanditRoleSubtitle } = require(
  path.join(TMP_DIR, 'data', 'panditSpecialties.js'),
);

let passed = 0;
function ok(cond, msg) {
  assert.ok(cond, msg);
  passed++;
  console.log('PASS', msg);
}

// 1. Offline / empty fallback keeps curated 9 baseline
const fallback = mergePublicPanditsDirectory([]);
ok(fallback.length === CURATED_PANDITS.length && fallback.length === 9, 'Empty API fallback retains 9 curated baseline Acharyas');

// 2. Merges curated 9 + newly approved DB pandits newest-first without overwriting null avatar with Rohit Tiwari
const sampleApi = [
  ...CURATED_PANDITS.map((c, idx) => ({
    id: `id-${idx}`,
    userId: `u-${idx}`,
    slug: c.slug,
    name: c.name,
    avatarUrl: c.image,
    bio: c.bio,
    experienceYears: null,
    languages: c.languages,
    specialties: c.specialties,
    isVerifiedBadge: true,
    hasSpecialBadge: true,
    specialBadgeTitle: c.specialBadgeTitle,
    followerCount: c.followerCount,
    createdAt: '2026-11-25T16:00:00Z',
  })),
  {
    id: 'id-rohit-new',
    userId: 'u-rohit-new',
    slug: 'rohit',
    name: 'पंडित रोहित त्रिपाठी  (ज्योतिषाचार्य)',
    avatarUrl: null,
    bio: 'Vedic astrology & karmkand',
    experienceYears: 10,
    languages: ['Hindi', 'Sanskrit', 'English'],
    specialties: ['Vedic Pooja', 'Kundli Matching / Astrology', 'Vastu Consultation'],
    isVerifiedBadge: true,
    hasSpecialBadge: true,
    specialBadgeTitle: 'आचार्य रत्न',
    followerCount: 0,
    createdAt: '2026-12-07T04:24:08.653Z',
  },
  {
    id: 'id-shyama',
    userId: 'u-shyama',
    slug: 'shyama-geet-bela',
    avatarUrl: '/uploads/avatars/shyama.jpg',
    bio: 'Bhajan Sandhya, kirtan',
    experienceYears: 5,
    languages: ['Hindi', 'English'],
    specialties: ['Ganesh Puja'],
    isVerifiedBadge: true,
    hasSpecialBadge: true,
    specialBadgeTitle: 'Sangeet',
    followerCount: 0,
    createdAt: '2026-12-08T12:40:58.028Z',
  },
];

const merged = mergePublicPanditsDirectory(sampleApi);
ok(merged.length === 11, 'Merged directory contains all 11 approved Pandits (9 curated + 2 new)');
ok(
  merged[0].slug === 'rohit-tiwari' &&
    merged[1].slug === 'santosh-shastri' &&
    merged[8].slug === 'nandkishor-tripathi',
  'Founders and curated senior Acharyas stay in curated order 0..8',
);
ok(
  merged[9].slug === 'shyama-geet-bela' && merged[10].slug === 'rohit',
  'Newly added approved Pandits appear cleanly after curated Acharyas ordered newest-first',
);
ok(
  merged[10].image === null && merged[9].image === '/uploads/avatars/shyama.jpg',
  'New Pandit with avatarUrl=null stays null for PanditAvatar monogram and uploaded photo is preserved',
);
ok(
  merged[10].experience === '10 Years Seva' && merged[9].experience === '5 Years Seva',
  'Parsed experienceYears formats to X Years Seva cleanly',
);
ok(
  merged[9].title === 'Ganesh Puja' && merged[9].titleHi === 'गणेश पूजा',
  'Bilingual subtitle derives localized role from specialties cleanly',
);

// 3. Revoked / removed Pandit excluded from API disappears immediately from homepage list
const withoutOneCurated = mergePublicPanditsDirectory(sampleApi.filter((x) => x.slug !== 'subhash-shastri'));
ok(
  withoutOneCurated.length === 10 && !withoutOneCurated.some((x) => x.slug === 'subhash-shastri'),
  'Revoked/deleted Pandit missing from /streamers/public is excluded from homepage list',
);

// 4. Specialty Hindi coverage
ok(
  translatePanditSpecialty('Kundli Matching / Astrology', 'hi') === 'कुंडली मिलान / ज्योतिष' &&
    buildPanditRoleSubtitle([], 'hi', null) === 'सत्यापित वैदिक आचार्य',
  'Hindi specialty translation and empty fallback subtitle work cleanly',
);

// 5. Integration assertions in HomeClient, SearchPalette, & PanditProfileClient
const homeSrc = fs.readFileSync(path.join(SRC_DIR, 'app', 'HomeClient.tsx'), 'utf8');
const searchSrc = fs.readFileSync(path.join(SRC_DIR, 'components', 'SearchPalette.tsx'), 'utf8');
const profileSrc = fs.readFileSync(path.join(SRC_DIR, 'app', 'pandit', '[id]', 'PanditProfileClient.tsx'), 'utf8');

ok(
  homeSrc.includes('/streamers/public') &&
    homeSrc.includes('mergePublicPanditsDirectory') &&
    homeSrc.includes('/pandit/${encodeURIComponent(p.slug)}/'),
  'HomeClient fetches /streamers/public and renders canonical trailing-slash /pandit/<slug>/ links',
);
ok(
  searchSrc.includes('/streamers/public') &&
    searchSrc.includes('<PanditAvatar') &&
    searchSrc.includes('/pandit/${encodeURIComponent(p.slug)}/'),
  'SearchPalette searches live approved Pandits with PanditAvatar and canonical links',
);
ok(
  profileSrc.includes('document.title = `${pandit.name}') &&
    profileSrc.includes('/streamers/profile/${encodeURIComponent(id)}'),
  'PanditProfileClient dynamically sets document.title and encodes slug lookups',
);

fs.rmSync(TMP_DIR, { recursive: true, force: true });
console.log(`\nALL FRONTEND HOMEPAGE SYNC CHECKS PASSED (${passed} assertions)`);
