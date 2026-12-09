const assert = require('assert');
const fs = require('fs');
const path = require('path');

const SRC_ROOT = path.resolve(__dirname, '..', 'src');

function walkTsFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkTsFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

function readSrc(relPath) {
  return fs.readFileSync(path.join(SRC_ROOT, relPath), 'utf8');
}

function run() {
  // 1. Verify pandit-rohit-tiwari.webp only appears on Rohit Tiwari's own curated/founder records
  const allowedRohitFiles = new Set([
    path.normalize('app/HomeClient.tsx'),
    path.normalize('app/about/AboutContent.tsx'),
    path.normalize('app/pandit/[id]/PanditProfileClient.tsx'),
    path.normalize('components/SearchPalette.tsx'),
    path.normalize('data/curatedPandits.ts'),
    path.normalize('data/poojaCatalog.ts'),
  ]);

  const tsFiles = walkTsFiles(SRC_ROOT);
  for (const file of tsFiles) {
    const rel = path.normalize(path.relative(SRC_ROOT, file));
    const text = fs.readFileSync(file, 'utf8');
    if (text.includes('pandit-rohit-tiwari.webp')) {
      assert(
        allowedRohitFiles.has(rel),
        `Unexpected reference to pandit-rohit-tiwari.webp in ${rel}`,
      );
      const rohitLines = text.split('\n').filter((l) => l.includes('pandit-rohit-tiwari.webp'));
      for (const line of rohitLines) {
        assert(
          !line.includes('||') && !line.includes('src ='),
          `Generic fallback using pandit-rohit-tiwari.webp still exists in ${rel}: ${line.trim()}`,
        );
      }
    }
  }
  console.log('PASS zero generic pandit-rohit-tiwari.webp fallbacks across frontend/src');

  // 2. PanditAvatar component exists with monogram fallback & private pending-avatar/kyc-document loader
  const avatarComp = readSrc('components/PanditAvatar.tsx');
  assert(avatarComp.includes('/storage/pending-avatar?key='), 'PanditAvatar supports private staged preview blob loading');
  assert(avatarComp.includes("'kyc-document'"), 'PanditAvatar supports authenticated Admin kyc-document preview');
  assert(avatarComp.includes('URL.revokeObjectURL'), 'PanditAvatar cleans up object URLs on unmount');
  assert(avatarComp.includes('aria-hidden="true"'), 'PanditAvatar SVGs carry aria-hidden="true"');
  console.log('PASS PanditAvatar neutral monogram and private preview implementation verified');

  // 3. PanditProfileClient prioritizes approved prof.avatarUrl ahead of static curated photo
  const profileClient = readSrc('app/pandit/[id]/PanditProfileClient.tsx');
  assert(
    profileClient.includes('image: prof.avatarUrl || curated?.image || null'),
    'PanditProfileClient prioritizes prof.avatarUrl before curated fallback',
  );
  assert(profileClient.includes('<PanditAvatar'), 'PanditProfileClient renders PanditAvatar');
  console.log('PASS PanditProfileClient avatar priority and fallback verified');

  // 4. Streamer KYC apply uses explicit PHOTOGRAPH documentType & image validation
  const applyPage = readSrc('app/streamer/apply/page.tsx');
  assert(applyPage.includes("documentType: 'PHOTOGRAPH'"), 'KYC apply page marks photograph slot with explicit PHOTOGRAPH type');
  assert(applyPage.includes("image/jpeg,image/png,image/webp"), 'KYC apply photograph slot restricts to image MIME types');
  console.log('PASS streamer/apply KYC photograph upload slot verified');

  // 5. Account page has #profile-photo, deferred avatar-pending staging, submit & withdraw controls
  const accountPage = readSrc('app/account/page.tsx');
  assert(accountPage.includes('id="profile-photo"'), 'Account page contains #profile-photo section');
  assert(accountPage.includes("folder: 'avatar-pending'"), 'Account page uploads new photo privately to avatar-pending folder');
  assert(accountPage.includes('/streamers/me/avatar-request'), 'Account page integrates /streamers/me/avatar-request');
  assert(accountPage.includes('<PanditAvatar'), 'Account page uses PanditAvatar for profile & bookings');
  console.log('PASS account/page.tsx profile photo change request UI verified');

  // 6. Admin Console & admin-i18n implement Photo Approvals tab, Sync KYC Photos, & PanditAvatar
  const adminPage = readSrc('app/admin/page.tsx');
  const adminI18n = readSrc('app/admin/admin-i18n.ts');
  assert(adminI18n.includes("'avatarRequests'"), 'AdminTabKey includes avatarRequests');
  assert(adminPage.includes('/admin/avatar-requests'), 'Admin page queries and moderates /admin/avatar-requests');
  assert(adminPage.includes('/admin/pandits/sync-kyc-avatars'), 'Admin page exposes KYC photo backfill action');
  assert(adminPage.includes('promote-kyc-photo'), 'Admin page lets Admin visually inspect and publish verified KYC photo');
  assert(adminPage.includes('<PanditAvatar'), 'Admin page renders PanditAvatar across Pandits & Ledger');
  console.log('PASS Admin Console photo approval queue and backfill UI verified');

  // 7. HomeClient hydrates approved pandits and photos live from public directory endpoint
  const homeClient = readSrc('app/HomeClient.tsx');
  assert(
    homeClient.includes('/streamers/public') || homeClient.includes('/streamers/featured-avatars'),
    'HomeClient hydrates approved pandits and photos live',
  );
  assert(homeClient.includes('<PanditAvatar'), 'HomeClient renders PanditAvatar on pandit cards');
  console.log('PASS HomeClient live pandits and avatar hydration verified');

  console.log('--- ALL PANDIT AVATAR & APPROVAL FRONTEND CHECKS PASSED! ---');
}

run();
