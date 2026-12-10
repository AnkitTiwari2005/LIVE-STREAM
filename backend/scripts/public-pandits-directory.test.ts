import 'reflect-metadata';
import * as assert from 'assert';
import { NotFoundException } from '@nestjs/common';
import { parsePublicPanditBio } from '../src/common/pandit-bio.util';
import { rewritePanditShellHtml } from '../src/common/pandit-html-meta.util';
import { dbActivity } from '../src/common/db-activity.coordinator';
import { StreamersService } from '../src/modules/streamers/streamers.service';

let passed = 0;
function ok(cond: any, msg: string) {
  assert.ok(cond, msg);
  passed++;
  console.log('PASS', msg);
}

(async () => {
  // 1. parsePublicPanditBio extracts experience & strips phone PII safely
  const p1 = parsePublicPanditBio('[10 years of experience | Contact: +91-9670842038] Vedic astrology & karmkand');
  ok(p1.experienceYears === 10 && p1.cleanBio === 'Vedic astrology & karmkand', 'Extracts 10 yrs experience and scrubs +91 phone');
  ok(!p1.cleanBio.includes('9670842038'), 'No raw digits leaked in bio 1');

  const p2 = parsePublicPanditBio('[5 years of experience | Contact: +91-9643880539] ');
  ok(p2.experienceYears === 5 && p2.cleanBio === '', 'Handles trailing empty bio after experience bracket');

  const p3 = parsePublicPanditBio('[1 year of experience | Contact: +91-9876543210] Sanskar rituals');
  ok(p3.experienceYears === 1 && p3.cleanBio === 'Sanskar rituals', 'Handles singular year of experience');

  const p4 = parsePublicPanditBio('Traditional 108 Gayatri mantra japa and 12 years of temple seva.');
  ok(p4.experienceYears === null && p4.cleanBio === 'Traditional 108 Gayatri mantra japa and 12 years of temple seva.', 'Preserves ritual numbers like 108 without false redaction');

  const p5 = parsePublicPanditBio('Bhajan Sandhya Contact: +91 98111 22334 daily kirtan 9811122334');
  ok(!p5.cleanBio.includes('98111') && p5.cleanBio.includes('Bhajan Sandhya') && p5.cleanBio.includes('daily kirtan'), 'Scrubs inline phone PII while preserving text');

  const p6 = parsePublicPanditBio(null);
  ok(p6.experienceYears === null && p6.cleanBio === '', 'Handles null bio cleanly');

  // 2. StreamersService.getPublicPandits filters strictly, scrubs PII, & honors dbActivity cache invalidation
  dbActivity.resetForTest();
  let dbCalls = 0;
  let capturedWhere: any = null;
  let returnUpdatedName = false;

  const mockPrisma: any = {
    streamerProfile: {
      findMany: async (args: any) => {
        dbCalls++;
        capturedWhere = args.where;
        return [
          {
            id: 'sp-retired',
            userId: 'u-ret',
            slug: 'aarav-sharma',
            bio: 'Retired demo',
            languages: ['Hindi'],
            specialties: ['Astrology'],
            isVerifiedBadge: true,
            hasSpecialBadge: false,
            specialBadgeTitle: null,
            followerCount: 0,
            createdAt: new Date('2026-11-01T00:00:00Z'),
            user: { id: 'u-ret', name: 'Aarav', avatarUrl: null, createdAt: new Date() },
            _count: { followers: 0 },
          },
          {
            id: 'sp-rohit-new',
            userId: 'u-rohit-new',
            slug: 'rohit',
            bio: '[10 years of experience | Contact: +91-9670842038] Vedic astrology & karmkand',
            languages: ['Hindi', 'Sanskrit'],
            specialties: ['Vedic Pooja', 'Vastu Consultation'],
            isVerifiedBadge: true,
            hasSpecialBadge: true,
            specialBadgeTitle: 'आचार्य रत्न',
            followerCount: 3,
            createdAt: new Date('2026-12-07T04:24:08.653Z'),
            user: {
              id: 'u-rohit-new',
              name: returnUpdatedName ? 'Pandit Rohit Ji Updated' : 'पंडित रोहित त्रिपाठी  (ज्योतिषाचार्य)',
              avatarUrl: null,
              email: 'private@example.com',
              createdAt: new Date(),
            },
            _count: { followers: 4 },
          },
        ];
      },
      findFirst: async () => ({
        id: 'sp-rohit-new',
        userId: 'u-rohit-new',
        slug: 'rohit',
        bio: '[10 years of experience | Contact: +91-9670842038] Vedic astrology & karmkand',
        languages: ['Hindi'],
        specialties: ['Vedic Pooja'],
        isVerifiedBadge: true,
        hasSpecialBadge: true,
        specialBadgeTitle: 'आचार्य रत्न',
        followerCount: 0,
        user: {
          id: 'u-rohit-new',
          name: 'पंडित रोहित त्रिपाठी',
          avatarUrl: null,
          status: 'ACTIVE',
          createdAt: new Date(),
        },
        _count: { followers: 2 },
      }),
    },
    stream: {
      findMany: async () => [],
    },
  };

  const svc = new StreamersService(mockPrisma);
  const list1 = await svc.getPublicPandits();
  ok(
    capturedWhere?.kycStatus === 'APPROVED' &&
      capturedWhere?.isVerifiedBadge === true &&
      capturedWhere?.user?.deletedAt === null &&
      capturedWhere?.user?.status === 'ACTIVE',
    'getPublicPandits filters APPROVED + isVerifiedBadge + ACTIVE non-deleted users',
  );
  ok(list1.length === 1 && list1[0].slug === 'rohit', 'Excludes retired slug and returns active approved pandit');
  ok(
    list1[0].bio === 'Vedic astrology & karmkand' &&
      list1[0].experienceYears === 10 &&
      !JSON.stringify(list1[0]).includes('9670842038') &&
      !('email' in list1[0]) &&
      !('kycDocuments' in list1[0]),
    'getPublicPandits strips phone PII and returns zero email/kycDocuments fields',
  );

  // Cache hit
  await svc.getPublicPandits();
  ok(dbCalls === 1, 'getPublicPandits serves cached response within TTL');

  // Cache invalidation via bumpPublicPanditsVersion
  returnUpdatedName = true;
  dbActivity.bumpPublicPanditsVersion();
  const list2 = await svc.getPublicPandits();
  ok(dbCalls === 2 && list2[0].name === 'Pandit Rohit Ji Updated', 'bumpPublicPanditsVersion invalidates cache immediately');

  // 3. getPublicProfile redacts phone PII & blocks SUSPENDED/BANNED users
  const pubProf = await svc.getPublicProfile('rohit');
  ok(
    pubProf.profile.bio === 'Vedic astrology & karmkand' &&
      pubProf.profile.experienceYears === 10 &&
      !JSON.stringify(pubProf).includes('9670842038'),
    'getPublicProfile redacts contact phone PII and returns experienceYears',
  );

  const suspendedSvc = new StreamersService({
    streamerProfile: {
      findFirst: async () => ({
        id: 'sp-susp',
        userId: 'u-susp',
        slug: 'susp',
        bio: 'test',
        languages: [],
        specialties: [],
        isVerifiedBadge: true,
        followerCount: 0,
        user: { id: 'u-susp', name: 'Susp', avatarUrl: null, status: 'SUSPENDED', createdAt: new Date() },
        _count: { followers: 0 },
      }),
    },
  } as any);
  let suspendedRejected = false;
  try {
    await suspendedSvc.getPublicProfile('susp');
  } catch (err) {
    suspendedRejected = err instanceof NotFoundException;
  }
  ok(suspendedRejected, 'getPublicProfile rejects SUSPENDED user with NotFoundException');

  // 4. rewritePanditShellHtml rewrites <head> metadata cleanly without touching <body>
  const sampleHtml = [
    '<!DOCTYPE html><html><head>',
    '<title>Pt. Rohit Tiwari | Param Darshan</title>',
    '<meta name="description" content="Old desc"/>',
    '<link rel="canonical" href="https://paramdarshan.com/pandit/rohit-tiwari/"/>',
    '<meta property="og:title" content="Old OG"/>',
    '<meta property="og:description" content="Old OG Desc"/>',
    '<meta property="og:url" content="https://paramdarshan.com/pandit/rohit-tiwari/"/>',
    '<meta name="twitter:title" content="Old TW"/>',
    '<meta name="twitter:description" content="Old TW Desc"/>',
    '</head><body><main>Pt. Rohit Tiwari static rsc payload</main></body></html>',
  ].join('');
  const rewritten = rewritePanditShellHtml(sampleHtml, {
    siteOrigin: 'https://paramdarshan.com',
    slug: 'shyama-geet-bela',
    name: 'Shyama & "Geet" <Bela>',
    bio: 'Bhajan Sandhya, kirtan',
  });
  ok(
    rewritten.includes('<title>Shyama &amp; &quot;Geet&quot; &lt;Bela&gt; — Verified Vedic Pandit | Param Darshan</title>') &&
      rewritten.includes('href="https://paramdarshan.com/pandit/shyama-geet-bela/"') &&
      rewritten.includes('property="og:url" content="https://paramdarshan.com/pandit/shyama-geet-bela/"') &&
      rewritten.includes('Pt. Rohit Tiwari static rsc payload'),
    'rewritePanditShellHtml rewrites escaped head SEO/OG tags and preserves body payload',
  );

  // 4b. `$` sequences in pandit-controlled name/bio must stay literal (String.replace special patterns)
  const dollarHtml = sampleHtml.replace('</head>', '<script>var shell=1;</script></head>');
  const dollarOut = rewritePanditShellHtml(dollarHtml, {
    siteOrigin: 'https://paramdarshan.com',
    slug: 'dollar-test',
    name: "Pt. A $' B $& C $$ D",
    bio: 'Dakshina $$101 for $` puja',
  });
  ok(
    (dollarOut.match(/<script>var shell=1;<\/script>/g) || []).length === 1 &&
      dollarOut.includes("<title>Pt. A $' B $&amp; C $$ D — Verified Vedic Pandit | Param Darshan</title>"),
    'rewritePanditShellHtml keeps $-patterns in name/bio literal (no head duplication or corruption)',
  );

  console.log(`\nALL PUBLIC PANDITS DIRECTORY CHECKS PASSED (${passed} assertions)`);
})();
