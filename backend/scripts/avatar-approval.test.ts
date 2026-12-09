/**
 * avatar-approval.test.ts
 *
 * Verifies:
 * 1. resolveKycPhotographKey (explicit PHOTOGRAPH slot + safe legacy 4-slot disambiguation)
 * 2. StreamersService.reviewKyc (KYC photo promotion to /uploads/avatars, ADMIN preservation, TX rollback cleanup)
 * 3. AdminService.getPanditsList (strict kycStatus: APPROVED filter + partial-mock safety) & toggleVerifiedBadge guard
 * 4. Pandit staged upload -> requestAvatarChange -> Admin reviewAvatarRequest (concurrency lock, cleanup, rejection)
 * 5. Direct PATCH /auth/profile avatarUrl rejection (UpdateProfileDto whitelist)
 * 6. AdminService.syncApprovedPanditAvatars backfill idempotency
 */
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ValidationPipe } from '@nestjs/common';
import { KycStatus, UserRole, UserStatus } from '@prisma/client';
import { StorageService } from '../src/modules/storage/storage.service';
import { StreamersService } from '../src/modules/streamers/streamers.service';
import { AdminService } from '../src/modules/admin/admin.service';
import { UpdateProfileDto } from '../src/modules/auth/dto/login.dto';
import { resolveKycPhotographKey, shouldPopulateAvatarFromKyc } from '../src/common/kyc-photo.util';

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);

function ok(cond: unknown, msg: string) {
  assert.ok(cond, msg);
  console.log(`PASS ${msg}`);
}

async function main() {
  const prevStorageRoot = process.env.STORAGE_ROOT;
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-avatar-test-'));
  process.env.STORAGE_ROOT = tmpRoot;

  try {
    const storageService = new StorageService();
    const uid = 'u-pandit-1';
    const otherUid = 'u-other-2';

    // 1. KYC photograph resolution & legacy 4-slot disambiguation
    const explicitKey = `kyc/${uid}_11111111111111111111111111111111.png`;
    const idKey = `kyc/${uid}_22222222222222222222222222222222.pdf`;
    const legacyPhotoKey = `kyc/${uid}_33333333333333333333333333333333.png`;

    ok(
      resolveKycPhotographKey(
        [
          { documentType: 'PHOTOGRAPH', storageKey: explicitKey },
          { documentType: 'AADHAAR', storageKey: idKey },
        ],
        uid,
      ) === explicitKey,
      'Resolves explicit PHOTOGRAPH key',
    );
    ok(
      resolveKycPhotographKey(
        [
          { documentType: 'PAN_OR_CERTIFICATE', storageKey: legacyPhotoKey },
          { documentType: 'AADHAAR', storageKey: idKey },
        ],
        uid,
      ) === null,
      'Never auto-promotes ambiguous legacy PAN_OR_CERTIFICATE slot without explicit Admin verification',
    );
    ok(
      resolveKycPhotographKey(
        [{ documentType: 'PAN_OR_CERTIFICATE', storageKey: legacyPhotoKey }],
        uid,
      ) === null,
      'Ignores standalone legacy 1-doc PAN_OR_CERTIFICATE without identity companion',
    );
    ok(
      resolveKycPhotographKey(
        [{ documentType: 'PHOTOGRAPH', storageKey: `kyc/${otherUid}_11111111111111111111111111111111.png` }],
        uid,
      ) === null,
      'Rejects cross-user KYC photograph key',
    );
    ok(shouldPopulateAvatarFromKyc(null), 'Should populate missing avatar from KYC');
    ok(
      shouldPopulateAvatarFromKyc('https://lh3.googleusercontent.com/a/abc'),
      'Should replace third-party Google OAuth avatar with KYC photo',
    );
    ok(
      !shouldPopulateAvatarFromKyc('/images/pandits/pandit-rohit-tiwari.webp'),
      'Preserves curated static image',
    );
    ok(
      !shouldPopulateAvatarFromKyc(`/uploads/avatars/${uid}_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png`),
      'Preserves existing local uploaded avatar',
    );

    // 2. Direct PATCH /auth/profile avatarUrl rejection
    const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true });
    let rejectedDirectAvatar = false;
    try {
      await pipe.transform(
        { name: 'Test Pandit', avatarUrl: 'https://evil.example/a.png' },
        { type: 'body', metatype: UpdateProfileDto },
      );
    } catch {
      rejectedDirectAvatar = true;
    }
    ok(rejectedDirectAvatar, 'UpdateProfileDto rejects direct avatarUrl updates');

    // 3. StreamersService.reviewKyc promotes KYC photo & handles TX rollback + preserves ADMIN role
    await storageService.saveFile(explicitKey, PNG_BYTES);

    let updatedUserRole: any = null;
    let updatedUserAvatar: string | null = null;
    const mockPrismaKyc: any = {
      streamerProfile: {
        findUnique: async () => ({
          id: 'sp-1',
          userId: uid,
          kycDocuments: [
            { documentType: 'PHOTOGRAPH', storageKey: explicitKey },
            { documentType: 'AADHAAR', storageKey: idKey },
          ],
          user: { id: uid, role: UserRole.ADMIN, avatarUrl: 'https://lh3.googleusercontent.com/a/avatar' },
        }),
        update: () => ({ op: 'sp.update' }),
      },
      auditLog: { create: () => ({ op: 'audit' }) },
      user: {
        update: (args: any) => {
          updatedUserRole = args.data.role;
          updatedUserAvatar = args.data.avatarUrl;
          return { op: 'user.update' };
        },
      },
      $transaction: async () => [],
    };

    const streamersSvc = new StreamersService(mockPrismaKyc, storageService);
    const kycRes = await streamersSvc.reviewKyc('sp-1', 'admin-1', 'admin@test.com', {
      decision: KycStatus.APPROVED,
    });
    ok(
      updatedUserRole === undefined &&
        typeof updatedUserAvatar === 'string' &&
        updatedUserAvatar.startsWith(`/uploads/avatars/${uid}_`),
      'reviewKyc promotes KYC photo for Pandit-Admin without overwriting ADMIN role',
    );
    ok(Boolean((kycRes as any).avatarUrl), 'reviewKyc returns promoted avatarUrl');

    // Cleanup file from first approval, test rollback cleanup when $transaction fails
    const committedAvatarUrl = updatedUserAvatar;
    const promotedFileKey1 = storageService.avatarUrlToStorageKey(committedAvatarUrl, uid)!;
    ok(fs.existsSync(path.join(tmpRoot, 'uploads', promotedFileKey1)), 'Promoted KYC avatar file written to uploads');

    const failPrismaKyc: any = {
      ...mockPrismaKyc,
      user: {
        update: () => ({ op: 'user.update.fail' }),
      },
      $transaction: async () => {
        throw new Error('DB outage');
      },
    };
    const beforeFiles = fs.readdirSync(path.join(tmpRoot, 'uploads', 'avatars')).length;
    let txThrew = false;
    try {
      await new StreamersService(failPrismaKyc, storageService).reviewKyc('sp-1', 'admin-1', 'admin@test.com', {
        decision: KycStatus.APPROVED,
      });
    } catch {
      txThrew = true;
    }
    const afterFiles = fs.readdirSync(path.join(tmpRoot, 'uploads', 'avatars')).length;
    ok(txThrew && beforeFiles === afterFiles, 'reviewKyc deletes newly promoted avatar file if transaction fails');

    // 4. AdminService.getPanditsList strict KYC filter + toggleVerifiedBadge guard
    let capturedWhere: any = null;
    const mockAdminPrisma: any = {
      streamerProfile: {
        findMany: async (args: any) => {
          capturedWhere = args?.where;
          return [
            {
              id: 'sp-approved',
              userId: uid,
              slug: 'pandit-1',
              bio: 'Vedic',
              languages: ['Hindi'],
              specialties: ['Pooja'],
              kycStatus: KycStatus.APPROVED,
              isVerifiedBadge: true,
              hasSpecialBadge: false,
              specialBadgeTitle: null,
              followerCount: 0,
              createdAt: new Date(),
              updatedAt: new Date(),
              user: {
                id: uid,
                name: 'Pandit One',
                email: 'p1@test.com',
                avatarUrl: updatedUserAvatar,
                role: UserRole.STREAMER,
                status: UserStatus.ACTIVE,
              },
              _count: { followers: 0 },
            },
          ];
        },
        findUnique: async () => ({
          id: 'sp-rejected',
          userId: 'u-rejected',
          kycStatus: KycStatus.REJECTED,
          user: { id: 'u-rejected', name: 'Rejected User', avatarUrl: null },
        }),
      },
      stream: { groupBy: async () => [] },
    };

    const adminSvcMock = new AdminService(mockAdminPrisma, {} as any, {} as any);
    const panditsList = await adminSvcMock.getPanditsList();
    ok(capturedWhere?.kycStatus === KycStatus.APPROVED, 'getPanditsList filters strictly by kycStatus: APPROVED');
    ok(panditsList.length === 1 && panditsList[0].hasPendingAvatarRequest === false, 'getPanditsList works cleanly even without avatarChangeRequest delegate');

    let blockedUnapprovedVerify = false;
    try {
      await adminSvcMock.toggleVerifiedBadge('sp-rejected', true, 'admin-1', 'a@test.com');
    } catch {
      blockedUnapprovedVerify = true;
    }
    ok(blockedUnapprovedVerify, 'toggleVerifiedBadge refuses to verify a REJECTED KYC applicant');

    // 5. End-to-end staged photo upload -> requestAvatarChange -> concurrent guard -> approve & reject cleanup
    const pendingKey1 = `avatar-pending/${uid}_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png`;
    await storageService.saveFile(pendingKey1, PNG_BYTES);
    const pendingKeyOther = `avatar-pending/${otherUid}_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.png`;
    await storageService.saveFile(pendingKeyOther, PNG_BYTES);

    const requestRows = new Map<string, any>();
    let currentDbAvatar = updatedUserAvatar;
    const txEmails: Array<{ decision: string; reason?: string | null }> = [];

    const mockFlowPrisma: any = {
      user: {
        findUnique: async ({ where }: any) => {
          if (where.id !== uid) return null;
          return {
            id: uid,
            name: 'Pandit One',
            email: 'p1@test.com',
            avatarUrl: currentDbAvatar,
            role: UserRole.STREAMER,
            status: UserStatus.ACTIVE,
            deletedAt: null,
            streamerProfile: { kycStatus: KycStatus.APPROVED },
          };
        },
        update: async ({ data }: any) => {
          currentDbAvatar = data.avatarUrl;
          return { id: uid, avatarUrl: currentDbAvatar };
        },
      },
      avatarChangeRequest: {
        findMany: async ({ where }: any) =>
          Array.from(requestRows.values()).filter(
            (r) => (!where?.userId || r.userId === where.userId) && (!where?.status || r.status === where.status),
          ),
        findUnique: async ({ where }: any) => {
          const row = requestRows.get(where.id);
          if (!row) return null;
          return {
            ...row,
            user: {
              id: uid,
              name: 'Pandit One',
              email: 'p1@test.com',
              avatarUrl: currentDbAvatar,
              deletedAt: null,
              status: UserStatus.ACTIVE,
            },
          };
        },
        updateMany: async ({ where, data }: any) => {
          let count = 0;
          for (const [k, row] of requestRows.entries()) {
            const matchId = !where.id || row.id === where.id;
            const matchUser = !where.userId || row.userId === where.userId;
            const matchStatus = !where.status || row.status === where.status;
            if (matchId && matchUser && matchStatus) {
              requestRows.set(k, { ...row, ...data });
              count++;
            }
          }
          return { count };
        },
        create: async ({ data }: any) => {
          const id = `req-${requestRows.size + 1}`;
          const rec = { id, ...data, createdAt: new Date(), updatedAt: new Date() };
          requestRows.set(id, rec);
          return rec;
        },
        count: async () => Array.from(requestRows.values()).filter((r) => r.status === 'PENDING').length,
      },
      auditLog: { create: async () => ({ id: 'audit-1' }) },
      $transaction: async (fn: any) => fn(mockFlowPrisma),
    };

    const mockMailer: any = {
      sendAvatarReviewEmail: async (_to: string, _name: string, decision: string, reason?: string | null) => {
        txEmails.push({ decision, reason });
      },
    };

    const flowStreamersSvc = new StreamersService(mockFlowPrisma, storageService, mockMailer);
    const flowAdminSvc = new AdminService(mockFlowPrisma, {} as any, {} as any, storageService, mockMailer);

    let crossUserBlocked = false;
    try {
      await flowStreamersSvc.requestAvatarChange(uid, pendingKeyOther);
    } catch {
      crossUserBlocked = true;
    }
    ok(crossUserBlocked, 'requestAvatarChange blocks submitting another user pending photo key');

    const submitted = await flowStreamersSvc.requestAvatarChange(uid, pendingKey1);
    const req1Id = submitted.request.id;
    ok(
      submitted.request.status === 'PENDING' &&
        submitted.request.previewUrl.includes('/api/v1/storage/pending-avatar?key='),
      'requestAvatarChange stores private staged PENDING request',
    );

    const oldAvatarPath = path.join(tmpRoot, 'uploads', promotedFileKey1);
    const approveRes = await flowAdminSvc.reviewAvatarRequest(req1Id, 'admin-1', 'admin@test.com', {
      decision: 'APPROVED',
    });
    ok(
      approveRes.avatarUrl.startsWith(`/uploads/avatars/${uid}_`) && approveRes.avatarUrl !== updatedUserAvatar,
      'Admin approval promotes pending photo to /uploads/avatars/ and updates User.avatarUrl',
    );
    ok(!fs.existsSync(path.join(tmpRoot, 'avatar-pending', `${uid}_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png`)), 'Admin approval deletes staged pending file');
    ok(!fs.existsSync(oldAvatarPath), 'Admin approval deletes superseded previous avatar file');
    ok(txEmails.some((e) => e.decision === 'APPROVED'), 'Admin approval triggers notification email');

    // Concurrent / duplicate review check
    let concurrentBlocked = false;
    try {
      await flowAdminSvc.reviewAvatarRequest(req1Id, 'admin-1', 'admin@test.com', { decision: 'REJECTED' });
    } catch {
      concurrentBlocked = true;
    }
    ok(concurrentBlocked, 'reviewAvatarRequest rejects second review on non-PENDING request');

    // Rejection flow cleans up staged file and preserves live avatar
    const pendingKey2 = `avatar-pending/${uid}_cccccccccccccccccccccccccccccccc.png`;
    await storageService.saveFile(pendingKey2, PNG_BYTES);
    const submitted2 = await flowStreamersSvc.requestAvatarChange(uid, pendingKey2);
    const liveBeforeReject = currentDbAvatar;
    await flowAdminSvc.reviewAvatarRequest(submitted2.request.id, 'admin-1', 'admin@test.com', {
      decision: 'REJECTED',
      rejectionReason: 'Too blurry',
    });
    ok(currentDbAvatar === liveBeforeReject, 'Admin rejection keeps existing live avatarUrl unchanged');
    ok(!fs.existsSync(path.join(tmpRoot, 'avatar-pending', `${uid}_cccccccccccccccccccccccccccccccc.png`)), 'Admin rejection deletes staged pending file');
    ok(txEmails.some((e) => e.decision === 'REJECTED' && e.reason === 'Too blurry'), 'Admin rejection records reason in email');

    // 6. syncApprovedPanditAvatars idempotency
    const backfillUid = 'u-backfill-1';
    const backfillKycKey = `kyc/${backfillUid}_dddddddddddddddddddddddddddddddd.png`;
    await storageService.saveFile(backfillKycKey, PNG_BYTES);
    const syncUpdates: Array<{ userId: string; avatarUrl: string }> = [];
    const syncPrisma: any = {
      streamerProfile: {
        findMany: async () => [
          {
            id: 'sp-bf-1',
            userId: backfillUid,
            kycStatus: KycStatus.APPROVED,
            kycDocuments: [{ documentType: 'PHOTOGRAPH', storageKey: backfillKycKey }],
            user: { id: backfillUid, name: 'Shyama Geet Bela', email: 's@test.com', avatarUrl: null },
          },
          {
            id: 'sp-bf-2',
            userId: 'u-rohit',
            kycStatus: KycStatus.APPROVED,
            kycDocuments: [{ documentType: 'PHOTOGRAPH', storageKey: backfillKycKey }],
            user: {
              id: 'u-rohit',
              name: 'Pandit Rohit Tiwari',
              email: 'r@test.com',
              avatarUrl: '/images/pandits/pandit-rohit-tiwari.webp',
            },
          },
        ],
      },
      user: {
        update: async ({ where, data }: any) => {
          syncUpdates.push({ userId: where.id, avatarUrl: data.avatarUrl });
          return { id: where.id, avatarUrl: data.avatarUrl };
        },
      },
      auditLog: { create: async () => ({ id: 'audit-sync' }) },
    };

    const syncAdminSvc = new AdminService(syncPrisma, {} as any, {} as any, storageService);
    const syncRes = await syncAdminSvc.syncApprovedPanditAvatars('admin-1', 'admin@test.com');
    ok(
      syncRes.scanned === 2 &&
        syncRes.updated === 1 &&
        syncRes.skipped === 1 &&
        syncUpdates[0]?.userId === backfillUid &&
        syncUpdates[0]?.avatarUrl.startsWith(`/uploads/avatars/${backfillUid}_`),
      'syncApprovedPanditAvatars populates missing KYC avatars while preserving curated/custom avatars',
    );

    // 7. Explicit Admin promotePanditKycPhoto (inspect-first legacy promotion) & startup orphan cleanup
    const legacyUid = 'u-legacy-4slot';
    const legacyKycKey = `kyc/${legacyUid}_eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee.png`;
    await storageService.saveFile(legacyKycKey, PNG_BYTES);
    const leakedOrphanKey = `avatars/${legacyUid}_99999999999999999999999999999999.png`;
    await storageService.saveFile(leakedOrphanKey, PNG_BYTES);
    const orphanDiskPath = path.join(tmpRoot, 'uploads', leakedOrphanKey);
    ok(fs.existsSync(orphanDiskPath), 'Unreferenced orphan avatar exists before onModuleInit cleanup');

    const promotedUpdates: Array<{ userId: string; avatarUrl: string }> = [];
    const legacyPrisma: any = {
      streamerProfile: {
        findUnique: async () => ({
          id: 'sp-legacy-1',
          userId: legacyUid,
          kycStatus: KycStatus.APPROVED,
          kycDocuments: [
            { documentType: 'PAN_OR_CERTIFICATE', storageKey: legacyKycKey },
            { documentType: 'AADHAAR', storageKey: `kyc/${legacyUid}_ffffffffffffffffffffffffffffffff.jpg` },
          ],
          user: { id: legacyUid, name: 'Legacy Pandit', email: 'l@test.com', avatarUrl: null, deletedAt: null },
        }),
      },
      user: {
        findMany: async () => [],
        update: async ({ where, data }: any) => {
          promotedUpdates.push({ userId: where.id, avatarUrl: data.avatarUrl });
          return { id: where.id, avatarUrl: data.avatarUrl };
        },
      },
      auditLog: { create: async () => ({ id: 'audit-promote' }) },
      $transaction: async (ops: any[]) => Promise.all(ops),
    };
    const legacyAdminSvc = new AdminService(legacyPrisma, {} as any, {} as any, storageService);
    await legacyAdminSvc.onModuleInit();
    ok(!fs.existsSync(orphanDiskPath), 'onModuleInit purges unreferenced orphaned avatar files on disk');
    ok(promotedUpdates.length === 0, 'onModuleInit never auto-promotes unverified legacy PAN_OR_CERTIFICATE slots');

    const promoteRes = await legacyAdminSvc.promotePanditKycPhoto(
      'sp-legacy-1',
      legacyKycKey,
      'admin-1',
      'admin@test.com',
    );
    ok(
      promotedUpdates.length === 1 &&
        promoteRes.avatarUrl.startsWith(`/uploads/avatars/${legacyUid}_`),
      'Admin promotePanditKycPhoto publishes verified KYC photo cleanly',
    );

    let foreignKeyBlocked = false;
    try {
      await legacyAdminSvc.promotePanditKycPhoto(
        'sp-legacy-1',
        `kyc/${legacyUid}_00000000000000000000000000000000.png`,
        'admin-1',
        'admin@test.com',
      );
    } catch {
      foreignKeyBlocked = true;
    }
    ok(foreignKeyBlocked, 'promotePanditKycPhoto rejects storageKeys not present in profile.kycDocuments');

    console.log('--- ALL AVATAR APPROVAL & KYC PHOTO TESTS PASSED! ---');
  } finally {
    if (prevStorageRoot === undefined) {
      delete process.env.STORAGE_ROOT;
    } else {
      process.env.STORAGE_ROOT = prevStorageRoot;
    }
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('Avatar approval test suite failed:', err);
  process.exit(1);
});
