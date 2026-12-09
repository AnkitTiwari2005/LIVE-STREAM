import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ConflictException,
  ForbiddenException,
  ServiceUnavailableException,
  Optional,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { ApplyStreamerDto, ReviewKycDto } from './dto/apply-streamer.dto';
import {
  KycStatus,
  UserRole,
  UserStatus,
  StreamStatus,
  PaymentStatus,
  StreamerEarningSource,
} from '@prisma/client';
import { resolveUniqueStreamerSlug } from '../../common/streamer-slug.util';
import { parsePublicPanditBio, RETIRED_PANDIT_SLUGS } from '../../common/pandit-bio.util';
import { dbActivity } from '../../common/db-activity.coordinator';
import {
  isOwnedKycImageKey,
  resolveKycPhotographKey,
  shouldPopulateAvatarFromKyc,
} from '../../common/kyc-photo.util';
import { StorageService } from '../storage/storage.service';
import { MailerService } from '../notifications/mailer.service';
import {
  COINS_PER_100_INR,
  STREAMER_SHARE_PERCENT,
  calculateCoinEarningsBreakdown,
} from '../../common/config/economy.constants';

const PUBLIC_PANDITS_CACHE_TTL_MS = 15_000;

@Injectable()
export class StreamersService {
  private readonly logger = new Logger(StreamersService.name);
  private publicPanditsCache: { data: any[]; expiresAt: number; version: number } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly storageService?: StorageService,
    @Optional() private readonly mailerService?: MailerService,
  ) {}

  private isAvatarTableUnavailableError(err: any): boolean {
    const code = err?.code;
    const msg = String(err?.message || '');
    return code === 'P2021' || msg.includes('AvatarChangeRequest');
  }

  async apply(userId: string, dto: ApplyStreamerDto) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { streamerProfile: true },
    });

    if (!user) throw new NotFoundException('User not found');

    if (user.streamerProfile?.kycStatus === KycStatus.APPROVED) {
      throw new ConflictException('You are already an approved streamer on the platform');
    }

    if (user.streamerProfile?.kycStatus === KycStatus.PENDING) {
      throw new ConflictException('Your streamer verification application is already pending review');
    }

    // N-01: Verify that every submitted KYC document was uploaded by this user.
    // The presigned-upload endpoint creates keys in the form kyc/<userId>_<random>.<ext>.
    // Rejecting any key that does not start with kyc/<userId>_ prevents one user from
    // referencing another user's documents (or attacker-crafted paths) in their application.
    if (dto.kycDocuments && dto.kycDocuments.length > 0) {
      for (const doc of dto.kycDocuments) {
        if (!doc.storageKey.startsWith(`kyc/${userId}_`)) {
          throw new ForbiddenException(
            'One or more KYC documents do not belong to this account. Please re-upload your documents.',
          );
        }
      }
    }

    const slug =
      user.streamerProfile?.slug ||
      (await resolveUniqueStreamerSlug(this.prisma, user.name, userId));

    const profile = await this.prisma.streamerProfile.upsert({
      where: { userId },
      update: {
        ...(user.streamerProfile?.slug ? {} : { slug }),
        bio: dto.bio,
        languages: dto.languages,
        specialties: dto.specialties,
        kycStatus: KycStatus.PENDING,
        // R-02: Cast to Prisma Json — KycDocDto[] is validated at DTO layer but
        // Prisma's Json type requires an explicit cast since it only knows InputJsonValue.
        kycDocuments: dto.kycDocuments ? (dto.kycDocuments as any) : null,
        rejectionReason: null,
      },
      create: {
        userId,
        slug,
        bio: dto.bio,
        languages: dto.languages,
        specialties: dto.specialties,
        kycStatus: KycStatus.PENDING,
        kycDocuments: dto.kycDocuments ? (dto.kycDocuments as any) : null,
      },
    });

    this.logger.log(`User ${userId} applied for streamer verification`);
    return {
      message: 'Streamer application submitted successfully. Administrator will review your credentials.',
      profile,
    };
  }

  async getPendingApplications() {
    return this.prisma.streamerProfile.findMany({
      where: { kycStatus: { in: [KycStatus.PENDING, KycStatus.MORE_INFO_NEEDED] } },
      include: {
        user: {
          select: { id: true, name: true, email: true, avatarUrl: true, createdAt: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async getMyProfile(userId: string) {
    return this.prisma.streamerProfile.findUnique({
      where: { userId },
      include: {
        user: { select: { id: true, name: true, email: true, avatarUrl: true, role: true } },
      },
    });
  }

  async reviewKyc(profileId: string, adminId: string, adminEmail: string, dto: ReviewKycDto) {
    if (dto.decision === KycStatus.PENDING) {
      throw new BadRequestException('Decision must be APPROVED, REJECTED, or MORE_INFO_NEEDED');
    }

    const profile = await this.prisma.streamerProfile.findUnique({
      where: { id: profileId },
      include: { user: true },
    });

    if (!profile) throw new NotFoundException('Streamer application not found');

    if (dto.decision === KycStatus.APPROVED) {
      let promotedAvatar: { storageKey: string; publicUrl: string } | null = null;
      const docs = Array.isArray(profile.kycDocuments) ? profile.kycDocuments : [];
      if (dto.approvedPhotoKey) {
        const cleanKey = dto.approvedPhotoKey.trim();
        const matchesApplicantDoc =
          isOwnedKycImageKey(cleanKey, profile.userId) &&
          docs.some((d: any) => d?.storageKey === cleanKey);
        if (!matchesApplicantDoc) {
          throw new BadRequestException('Selected KYC photo key does not belong to this applicant');
        }
        if (this.storageService) {
          promotedAvatar = await this.storageService.promotePrivateImageToPublicAvatar(
            cleanKey,
            'kyc',
            profile.userId,
          );
          if (!promotedAvatar) {
            throw new BadRequestException('Selected KYC photograph file was not found in storage');
          }
        }
      } else if (
        !dto.skipPhotoPromotion &&
        this.storageService &&
        shouldPopulateAvatarFromKyc(profile.user?.avatarUrl)
      ) {
        const kycPhotoKey = resolveKycPhotographKey(profile.kycDocuments, profile.userId);
        if (kycPhotoKey) {
          try {
            promotedAvatar = await this.storageService.promotePrivateImageToPublicAvatar(
              kycPhotoKey,
              'kyc',
              profile.userId,
            );
            if (!promotedAvatar) {
              this.logger.warn(
                `KYC photograph [${kycPhotoKey}] missing on disk during approval for user [${profile.userId}]`,
              );
            }
          } catch (err: any) {
            this.logger.warn(
              `Failed to promote KYC photograph [${kycPhotoKey}] for user [${profile.userId}]: ${err?.message || err}`,
            );
          }
        }
      }

      const userUpdateData: { role?: UserRole; avatarUrl?: string } = {};
      // B-15: Never downgrade an ADMIN to STREAMER
      if (profile.user.role !== UserRole.ADMIN) {
        userUpdateData.role = UserRole.STREAMER;
      }
      if (promotedAvatar?.publicUrl) {
        userUpdateData.avatarUrl = promotedAvatar.publicUrl;
      }

      const ops: any[] = [
        this.prisma.streamerProfile.update({
          where: { id: profileId },
          data: {
            kycStatus: KycStatus.APPROVED,
            isVerifiedBadge: true,
            kycReviewedAt: new Date(),
            rejectionReason: null,
          },
        }),
        this.prisma.auditLog.create({
          data: {
            actorId: adminId,
            actorEmail: adminEmail,
            action: 'STREAMER_KYC_APPROVED',
            targetResource: `StreamerProfile:${profileId}`,
            details: {
              applicantUserId: profile.userId,
              decision: 'APPROVED',
              ...(promotedAvatar ? { promotedAvatarUrl: promotedAvatar.publicUrl } : {}),
            },
          },
        }),
      ];

      if (Object.keys(userUpdateData).length > 0) {
        ops.push(
          this.prisma.user.update({
            where: { id: profile.userId },
            data: userUpdateData,
          }),
        );
      }

      try {
        await this.prisma.$transaction(ops);
      } catch (err) {
        if (promotedAvatar?.storageKey && this.storageService) {
          await this.storageService.deleteFile(promotedAvatar.storageKey).catch(() => {});
        }
        throw err;
      }
      dbActivity.bumpPublicPanditsVersion();
      return {
        message: 'Streamer application approved successfully. Verified badge awarded.',
        ...(promotedAvatar ? { avatarUrl: promotedAvatar.publicUrl } : {}),
      };
    }

    // Decision is REJECTED or MORE_INFO_NEEDED
    const ops: any[] = [
      this.prisma.streamerProfile.update({
        where: { id: profileId },
        data: {
          kycStatus: dto.decision,
          isVerifiedBadge: false, // B-15: Revoke verified badge on rejection
          rejectionReason: dto.rejectionReason || null,
          kycReviewedAt: new Date(),
        },
      }),
      this.prisma.auditLog.create({
        data: {
          actorId: adminId,
          actorEmail: adminEmail,
          action: `STREAMER_KYC_${dto.decision}`,
          targetResource: `StreamerProfile:${profileId}`,
          details: {
            applicantUserId: profile.userId,
            decision: dto.decision,
            reason: dto.rejectionReason,
          },
        },
      }),
    ];

    // B-15: Reset role to VIEWER if a previously approved streamer is rejected or revoked
    if (profile.user.role === UserRole.STREAMER) {
      ops.push(
        this.prisma.user.update({
          where: { id: profile.userId },
          data: { role: UserRole.VIEWER },
        }),
      );
    }

    await this.prisma.$transaction(ops);
    dbActivity.bumpPublicPanditsVersion();
    return { message: `Streamer application updated with decision: ${dto.decision}` };
  }

  async getPublicPandits() {
    const now = Date.now();
    const version = dbActivity.getPublicPanditsVersion();
    if (
      this.publicPanditsCache &&
      now < this.publicPanditsCache.expiresAt &&
      this.publicPanditsCache.version === version
    ) {
      return this.publicPanditsCache.data;
    }

    const profiles = await this.prisma.streamerProfile.findMany({
      where: {
        kycStatus: KycStatus.APPROVED,
        isVerifiedBadge: true,
        slug: { not: null },
        user: {
          deletedAt: null,
          status: UserStatus.ACTIVE,
        },
      },
      select: {
        id: true,
        userId: true,
        slug: true,
        bio: true,
        languages: true,
        specialties: true,
        isVerifiedBadge: true,
        hasSpecialBadge: true,
        specialBadgeTitle: true,
        followerCount: true,
        createdAt: true,
        user: {
          select: {
            id: true,
            name: true,
            avatarUrl: true,
            createdAt: true,
          },
        },
        _count: {
          select: { followers: true },
        },
      },
      orderBy: [{ createdAt: 'desc' }],
    });

    const sanitized = profiles
      .filter((row: any) => {
        const slug = typeof row.slug === 'string' ? row.slug.trim().toLowerCase() : '';
        return Boolean(slug) && !RETIRED_PANDIT_SLUGS.has(slug);
      })
      .map((row: any) => {
        const { cleanBio, experienceYears } = parsePublicPanditBio(row.bio);
        return {
          id: row.id,
          userId: row.userId,
          slug: row.slug,
          name: row.user?.name || 'Verified Pandit Ji',
          avatarUrl: row.user?.avatarUrl ?? null,
          bio: cleanBio,
          experienceYears,
          languages: Array.isArray(row.languages) ? row.languages : [],
          specialties: Array.isArray(row.specialties) ? row.specialties : [],
          isVerifiedBadge: row.isVerifiedBadge,
          hasSpecialBadge: Boolean(row.hasSpecialBadge),
          specialBadgeTitle: row.specialBadgeTitle || 'आचार्य रत्न',
          followerCount: row._count?.followers ?? row.followerCount ?? 0,
          createdAt: row.createdAt,
        };
      });

    this.publicPanditsCache = {
      data: sanitized,
      expiresAt: now + PUBLIC_PANDITS_CACHE_TTL_MS,
      version: dbActivity.getPublicPanditsVersion(),
    };
    return sanitized;
  }

  async getPublicProfile(profileIdOrUserId: string) {
    const rawKey = (profileIdOrUserId || '').trim();
    const normalizedSlug = rawKey.toLowerCase();

    const profile = await this.prisma.streamerProfile.findFirst({
      where: {
        OR: [{ id: rawKey }, { userId: rawKey }, { slug: normalizedSlug }],
        kycStatus: KycStatus.APPROVED,
        user: {
          deletedAt: null,
          status: { not: UserStatus.DELETION_REQUESTED },
        },
      },
      include: {
        user: {
          select: { id: true, name: true, avatarUrl: true, status: true, createdAt: true },
        },
        _count: { select: { followers: true } },
      },
    });

    if (
      !profile ||
      profile.user?.status === UserStatus.BANNED ||
      profile.user?.status === UserStatus.SUSPENDED
    ) {
      throw new NotFoundException('Verified streamer profile not found');
    }

    // Fetch live streams and upcoming scheduled streams (FR-S3)
    const activeStreams = await this.prisma.stream.findMany({
      where: {
        streamerId: profile.userId,
        visibility: 'PUBLIC',
        status: { in: [StreamStatus.LIVE, StreamStatus.SCHEDULED] },
      },
      include: { category: true },
      orderBy: { scheduledAt: 'asc' },
    });

    const { cleanBio, experienceYears } = parsePublicPanditBio(profile.bio);

    return {
      profile: {
        id: profile.id,
        userId: profile.userId,
        slug: (profile as any).slug ?? null,
        name: profile.user.name,
        avatarUrl: profile.user.avatarUrl,
        bio: cleanBio,
        experienceYears,
        languages: profile.languages,
        specialties: profile.specialties,
        isVerifiedBadge: profile.isVerifiedBadge,
        hasSpecialBadge: (profile as any).hasSpecialBadge ?? false,
        specialBadgeTitle: (profile as any).specialBadgeTitle ?? 'आचार्य रत्न',
        followerCount: (profile as any)._count?.followers ?? profile.followerCount,
      },
      streams: activeStreams,
    };
  }

  async follow(followerId: string, streamerProfileId: string) {
    const profile: any = await this.prisma.streamerProfile.findUnique({
      where: { id: streamerProfileId },
      include: { user: { select: { deletedAt: true, status: true } } },
    });
    if (!profile || profile.user?.deletedAt || profile.user?.status === UserStatus.DELETION_REQUESTED) {
      throw new NotFoundException('Streamer not found');
    }

    const follower = await this.prisma.user.findUnique({
      where: { id: followerId },
      select: { isEmailVerified: true },
    });
    if (!follower?.isEmailVerified) {
      throw new BadRequestException('Email address must be verified before following streamers (FR-A2)');
    }

    try {
      await this.prisma.$transaction([
        this.prisma.follow.create({
          data: {
            followerId,
            streamerId: streamerProfileId,
          },
        }),
        this.prisma.streamerProfile.update({
          where: { id: streamerProfileId },
          data: { followerCount: { increment: 1 } },
        }),
      ]);
      return { following: true };
    } catch {
      return { following: true, message: 'Already following' };
    }
  }

  async unfollow(followerId: string, streamerProfileId: string) {
    try {
      await this.prisma.$transaction([
        this.prisma.follow.delete({
          where: {
            followerId_streamerId: {
              followerId,
              streamerId: streamerProfileId,
            },
          },
        }),
        this.prisma.streamerProfile.update({
          where: { id: streamerProfileId },
          data: { followerCount: { decrement: 1 } },
        }),
      ]);
      return { following: false };
    } catch {
      return { following: false };
    }
  }

  async getStreamEarnings(streamId: string, userId: string, userRole?: string) {
    const stream = await this.prisma.stream.findUnique({
      where: { id: streamId },
      select: { id: true, title: true, streamerId: true, deletedAt: true },
    });

    if (!stream || stream.deletedAt) {
      throw new NotFoundException('Stream not found');
    }

    if (stream.streamerId !== userId && userRole !== UserRole.ADMIN) {
      throw new ForbiddenException('You do not have permission to view earnings for this stream');
    }

    const grouped = await this.prisma.streamerEarning.groupBy({
      by: ['source'],
      where: { streamId },
      _sum: { coins: true },
    });

    let dakshinaCoins = 0;
    let watchTimeCoins = 0;
    for (const row of grouped) {
      const sumCoins = row._sum.coins || 0;
      if (row.source === StreamerEarningSource.DAKSHINA) {
        dakshinaCoins += sumCoins;
      } else if (row.source === StreamerEarningSource.WATCH_TIME) {
        watchTimeCoins += sumCoins;
      }
    }

    const totalCoins = dakshinaCoins + watchTimeCoins;
    const breakdown = calculateCoinEarningsBreakdown(totalCoins);

    return {
      streamId: stream.id,
      title: stream.title,
      totalCoins,
      dakshinaCoins,
      watchTimeCoins,
      grossInr: breakdown.grossInr,
      netInr: breakdown.netInr,
      platformFeeInr: breakdown.platformFeeInr,
      panditSharePercentage: STREAMER_SHARE_PERCENT,
      coinsPer100Inr: COINS_PER_100_INR,
    };
  }

  async getStreamerEarnings(userId: string, userRole?: string) {
    const isAdmin = userRole === UserRole.ADMIN;
    const streamWhere: any = isAdmin ? { deletedAt: null } : { streamerId: userId, deletedAt: null };
    // N13: the per-stream table shows the latest 50 streams, but every total must cover ALL streams.
    const [streams, totalStreams] = await Promise.all([
      this.prisma.stream.findMany({
        where: streamWhere,
        select: {
          id: true,
          title: true,
          visibility: true,
          status: true,
          startedAt: true,
          endedAt: true,
          durationSeconds: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      this.prisma.stream.count({ where: streamWhere }),
    ]);
    const streamIds = streams.map((s) => s.id);
    const streamMap = new Map(streams.map((s) => [s.id, s]));

    if (streamIds.length === 0) {
      return {
        totalStreams: 0,
        totalCoins: 0,
        dakshinaCoins: 0,
        watchTimeCoins: 0,
        grossInr: 0,
        netEarningsInr: 0,
        platformFeeInr: 0,
        panditSharePercentage: STREAMER_SHARE_PERCENT,
        coinsPer100Inr: COINS_PER_100_INR,
        totalWatchMinutes: 0,
        totalCoinsConsumed: 0,
        perStreamEarnings: [],
        recentDakshina: [],
        legacyInr: {
          totalDakshinaInr: 0,
          netEarningsInr: 0,
          platformFeeInr: 0,
          count: 0,
        },
      };
    }

    const [
      earningBySource,
      earningByStreamAndSource,
      dakshinaOfferings,
      legacyAggregate,
      viewingAggregate,
    ] = await Promise.all([
      this.prisma.streamerEarning.groupBy({
        by: ['source'],
        where: { stream: streamWhere },
        _sum: { coins: true },
      }),
      this.prisma.streamerEarning.groupBy({
        by: ['streamId', 'source'],
        where: { streamId: { in: streamIds } },
        _sum: { coins: true },
      }),
      this.prisma.dakshinaOffering.findMany({
        where: {
          stream: streamWhere,
          status: PaymentStatus.SUCCESS,
        },
        orderBy: { createdAt: 'desc' },
        take: 30,
        select: {
          id: true,
          coins: true,
          amount: true,
          devoteeName: true,
          createdAt: true,
          streamId: true,
        },
      }),
      this.prisma.dakshinaOffering.aggregate({
        where: {
          stream: streamWhere,
          status: PaymentStatus.SUCCESS,
          coins: null,
          amount: { not: null },
        },
        _sum: { amount: true },
        _count: { id: true },
      }),
      this.prisma.streamViewingSession.aggregate({
        where: { stream: streamWhere },
        _sum: {
          totalMinutesWatched: true,
          totalCoinsDebited: true,
        },
      }),
    ]);

    let dakshinaCoins = 0;
    let watchTimeCoins = 0;
    for (const row of earningBySource) {
      const sumCoins = row._sum.coins || 0;
      if (row.source === StreamerEarningSource.DAKSHINA) {
        dakshinaCoins += sumCoins;
      } else if (row.source === StreamerEarningSource.WATCH_TIME) {
        watchTimeCoins += sumCoins;
      }
    }

    const totalCoins = dakshinaCoins + watchTimeCoins;
    const totalsBreakdown = calculateCoinEarningsBreakdown(totalCoins);

    // Build per-stream earning summaries
    const perStreamCoinsMap = new Map<string, { dakshinaCoins: number; watchTimeCoins: number }>();
    for (const row of earningByStreamAndSource) {
      const entry = perStreamCoinsMap.get(row.streamId) || { dakshinaCoins: 0, watchTimeCoins: 0 };
      const sumCoins = row._sum.coins || 0;
      if (row.source === StreamerEarningSource.DAKSHINA) {
        entry.dakshinaCoins += sumCoins;
      } else if (row.source === StreamerEarningSource.WATCH_TIME) {
        entry.watchTimeCoins += sumCoins;
      }
      perStreamCoinsMap.set(row.streamId, entry);
    }

    const perStreamEarnings = streams.map((s) => {
      const c = perStreamCoinsMap.get(s.id) || { dakshinaCoins: 0, watchTimeCoins: 0 };
      const streamTotalCoins = c.dakshinaCoins + c.watchTimeCoins;
      const b = calculateCoinEarningsBreakdown(streamTotalCoins);
      return {
        streamId: s.id,
        title: s.title,
        visibility: s.visibility,
        status: s.status,
        startedAt: s.startedAt,
        dakshinaCoins: c.dakshinaCoins,
        watchTimeCoins: c.watchTimeCoins,
        totalCoins: streamTotalCoins,
        grossInr: b.grossInr,
        netInr: b.netInr,
        platformFeeInr: b.platformFeeInr,
      };
    });

    // Legacy pre-cutover INR offerings kept visible separately without polluting coin totals
    const legacyTotalInr = Number(legacyAggregate._sum.amount || 0);
    const legacyGrossPaise = Math.round(legacyTotalInr * 100);
    const legacyNetPaise = Math.round((legacyGrossPaise * STREAMER_SHARE_PERCENT) / 100);
    const legacyFeePaise = legacyGrossPaise - legacyNetPaise;

    const totalWatchMinutes = viewingAggregate._sum.totalMinutesWatched || 0;
    const totalCoinsConsumed = viewingAggregate._sum.totalCoinsDebited || 0;

    return {
      totalStreams,
      totalCoins,
      dakshinaCoins,
      watchTimeCoins,
      grossInr: totalsBreakdown.grossInr,
      netEarningsInr: totalsBreakdown.netInr,
      platformFeeInr: totalsBreakdown.platformFeeInr,
      panditSharePercentage: STREAMER_SHARE_PERCENT,
      coinsPer100Inr: COINS_PER_100_INR,
      totalWatchMinutes,
      totalCoinsConsumed,
      perStreamEarnings,
      recentDakshina: dakshinaOfferings.map((d) => {
        const isLegacyInr = d.coins === null || d.coins === undefined;
        if (!isLegacyInr && typeof d.coins === 'number') {
          const b = calculateCoinEarningsBreakdown(d.coins);
          return {
            id: d.id,
            coins: d.coins,
            isLegacyInr: false,
            legacyAmountInr: null,
            grossInr: b.grossInr,
            netInr: b.netInr,
            platformFeeInr: b.platformFeeInr,
            devoteeName: d.devoteeName,
            createdAt: d.createdAt,
            streamId: d.streamId,
            streamTitle: streamMap.get(d.streamId)?.title || 'Sacred Darshan',
          };
        }
        const amt = Number(d.amount || 0);
        const grossP = Math.round(amt * 100);
        const netP = Math.round((grossP * STREAMER_SHARE_PERCENT) / 100);
        const feeP = grossP - netP;
        return {
          id: d.id,
          coins: 0,
          isLegacyInr: true,
          legacyAmountInr: amt,
          grossInr: grossP / 100,
          netInr: netP / 100,
          platformFeeInr: feeP / 100,
          devoteeName: d.devoteeName,
          createdAt: d.createdAt,
          streamId: d.streamId,
          streamTitle: streamMap.get(d.streamId)?.title || 'Sacred Darshan',
        };
      }),
      legacyInr: {
        totalDakshinaInr: legacyGrossPaise / 100,
        netEarningsInr: legacyNetPaise / 100,
        platformFeeInr: legacyFeePaise / 100,
        count: legacyAggregate._count.id || 0,
      },
    };
  }

  async getPublicFeaturedAvatars() {
    const profiles = await this.prisma.streamerProfile.findMany({
      where: {
        kycStatus: KycStatus.APPROVED,
        slug: { not: null },
        user: {
          deletedAt: null,
          status: { not: UserStatus.DELETION_REQUESTED },
          avatarUrl: { not: null },
        },
      },
      select: {
        slug: true,
        user: { select: { avatarUrl: true } },
      },
    });

    const avatars: Record<string, string> = {};
    for (const row of profiles) {
      if (row.slug && row.user?.avatarUrl) {
        avatars[row.slug] = row.user.avatarUrl;
      }
    }
    return { avatars };
  }

  async getMyAvatarRequest(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        avatarUrl: true,
        streamerProfile: { select: { kycStatus: true } },
      },
    });
    if (!user) throw new NotFoundException('User not found');

    const delegate = (this.prisma as any).avatarChangeRequest;
    if (!delegate?.findMany) {
      return {
        currentAvatarUrl: user.avatarUrl ?? null,
        pendingRequest: null,
        latestRequest: null,
      };
    }

    try {
      const recent = await delegate.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 5,
      });
      const pendingRequest = recent.find((r: any) => r.status === 'PENDING') || null;
      const latestRequest = recent[0] || null;
      return {
        currentAvatarUrl: user.avatarUrl ?? null,
        pendingRequest: pendingRequest
          ? {
              ...pendingRequest,
              previewUrl: `/api/v1/storage/pending-avatar?key=${encodeURIComponent(pendingRequest.storageKey)}`,
            }
          : null,
        latestRequest: latestRequest
          ? {
              ...latestRequest,
              ...(latestRequest.status === 'PENDING'
                ? { previewUrl: `/api/v1/storage/pending-avatar?key=${encodeURIComponent(latestRequest.storageKey)}` }
                : {}),
            }
          : null,
      };
    } catch (err: any) {
      if (this.isAvatarTableUnavailableError(err)) {
        return {
          currentAvatarUrl: user.avatarUrl ?? null,
          pendingRequest: null,
          latestRequest: null,
        };
      }
      throw err;
    }
  }

  async requestAvatarChange(userId: string, storageKey: string) {
    const cleanKey = (storageKey || '').trim();
    if (!cleanKey.startsWith(`avatar-pending/${userId}_`)) {
      throw new ForbiddenException('Storage key does not belong to your account or is not a staged avatar');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { streamerProfile: true },
    });
    if (!user || user.deletedAt || user.status === UserStatus.DELETION_REQUESTED) {
      throw new NotFoundException('User account not found');
    }
    if (user.status === UserStatus.BANNED || user.status === UserStatus.SUSPENDED) {
      throw new ForbiddenException('Suspended accounts cannot update profile photos');
    }

    const isApprovedPandit =
      user.streamerProfile?.kycStatus === KycStatus.APPROVED ||
      (user.role === UserRole.STREAMER && user.streamerProfile?.kycStatus !== KycStatus.REJECTED);
    if (!isApprovedPandit) {
      throw new ForbiddenException('Only approved Pandits can submit a profile photo change for review');
    }

    if (this.storageService) {
      this.storageService.getPendingAvatarFile(cleanKey);
    }

    const delegate = (this.prisma as any).avatarChangeRequest;
    if (!delegate?.create) {
      throw new ServiceUnavailableException('Profile photo approval service is initializing. Please try again shortly.');
    }

    const previewUrl = `/api/v1/storage/pending-avatar?key=${encodeURIComponent(cleanKey)}`;

    try {
      const { created, supersededKeys } = await this.prisma.$transaction(async (tx: any) => {
        const txDelegate = tx.avatarChangeRequest;
        const previousPending = await txDelegate.findMany({
          where: { userId, status: 'PENDING' },
          select: { id: true, storageKey: true },
        });
        if (previousPending.length > 0) {
          await txDelegate.updateMany({
            where: { userId, status: 'PENDING' },
            data: { status: 'CANCELLED', reviewedAt: new Date() },
          });
        }

        const record = await txDelegate.create({
          data: {
            userId,
            storageKey: cleanKey,
            avatarUrl: previewUrl,
            status: 'PENDING',
          },
        });

        await tx.auditLog.create({
          data: {
            actorId: userId,
            actorEmail: user.email,
            action: 'PANDIT_AVATAR_CHANGE_REQUESTED',
            targetResource: `AvatarChangeRequest:${record.id}`,
            details: { storageKey: cleanKey },
          },
        });

        return {
          created: record,
          supersededKeys: previousPending
            .map((p: any) => p.storageKey)
            .filter((k: string) => k && k !== cleanKey),
        };
      });

      if (this.storageService && supersededKeys.length > 0) {
        for (const oldKey of supersededKeys) {
          await this.storageService.deleteFile(oldKey).catch(() => {});
        }
      }

      return {
        message: 'Profile photo submitted for Admin review.',
        request: {
          ...created,
          previewUrl,
        },
      };
    } catch (err: any) {
      if (this.isAvatarTableUnavailableError(err)) {
        throw new ServiceUnavailableException('Profile photo approval table is not yet ready.');
      }
      throw err;
    }
  }

  async cancelMyAvatarRequest(userId: string) {
    const delegate = (this.prisma as any).avatarChangeRequest;
    if (!delegate?.findMany) {
      return { cancelled: 0 };
    }

    try {
      const { keysToDelete, cancelledCount } = await this.prisma.$transaction(async (tx: any) => {
        const pending = await tx.avatarChangeRequest.findMany({
          where: { userId, status: 'PENDING' },
          select: { id: true, storageKey: true },
        });
        if (pending.length === 0) {
          return { keysToDelete: [] as string[], cancelledCount: 0 };
        }
        await tx.avatarChangeRequest.updateMany({
          where: { userId, status: 'PENDING' },
          data: { status: 'CANCELLED', reviewedAt: new Date() },
        });
        await tx.auditLog.create({
          data: {
            actorId: userId,
            actorEmail: 'pandit@paramdarshan.com',
            action: 'PANDIT_AVATAR_CHANGE_CANCELLED',
            targetResource: `User:${userId}`,
            details: { cancelledIds: pending.map((p: any) => p.id) },
          },
        });
        return {
          keysToDelete: pending.map((p: any) => p.storageKey).filter(Boolean),
          cancelledCount: pending.length,
        };
      });

      if (this.storageService && keysToDelete.length > 0) {
        for (const key of keysToDelete) {
          await this.storageService.deleteFile(key).catch(() => {});
        }
      }

      return { cancelled: cancelledCount };
    } catch (err: any) {
      if (this.isAvatarTableUnavailableError(err)) {
        return { cancelled: 0 };
      }
      throw err;
    }
  }
}
