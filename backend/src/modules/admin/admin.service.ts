import { finalizeStreamRecord } from '../../common/stream-lifecycle';
import { calculateCoinEarningsBreakdown } from '../../common/config/economy.constants';
import { Injectable, NotFoundException, BadRequestException, ForbiddenException, ConflictException, ServiceUnavailableException, Inject, Optional, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import {
  UserStatus,
  StreamStatus,
  UserRole,
  KycStatus,
  PaymentStatus,
  WalletTxType,
  WalletTxCategory,
} from '@prisma/client';
import {
  IVideoProviderService,
  VIDEO_PROVIDER_TOKEN,
} from '../video/interfaces/video-provider.interface';
import { ChatService } from '../chat/chat.service';
import { StorageService } from '../storage/storage.service';
import { MailerService } from '../notifications/mailer.service';
import { dbActivity } from '../../common/db-activity.coordinator';
import { performAccountErasureTx, deleteKycFilesBestEffort } from '../../common/account-erasure.util';
import {
  extractLocalAvatarStorageKey,
  isOwnedKycImageKey,
  resolveKycPhotographKey,
  shouldPopulateAvatarFromKyc,
} from '../../common/kyc-photo.util';

/** Masks a devotee email for privacy: "ab***@gmail.com" */
function maskEmail(email: string): string {
  if (!email || !email.includes('@')) return email;
  const [user, domain] = email.split('@');
  const visible = user.slice(0, Math.min(2, user.length));
  return `${visible}***@${domain}`;
}

const CATEGORY_CACHE_TTL_MS = 5 * 60_000;
const COIN_PURCHASE_STATUSES = ['ALL', 'PENDING', 'SUCCESS', 'FAILED', 'REFUNDED'] as const;
const WALLET_TX_TYPES = ['ALL', 'CREDIT', 'DEBIT'] as const;
const WALLET_TX_CATEGORIES = [
  'ALL',
  'JOINING_BONUS',
  'TOPUP_PURCHASE',
  'STREAM_METERED_VIEW',
  'DAKSHINA_OFFERING',
  'ADMIN_ADJUSTMENT',
  'PROMOTIONAL_REWARD',
] as const;

function normalizePageLimit(page?: number, limit?: number, defaultLimit = 50, maxLimit = 200) {
  const safePage = Number.isFinite(page) && (page as number) >= 1 ? Math.floor(page as number) : 1;
  const safeLimit =
    Number.isFinite(limit) && (limit as number) >= 1
      ? Math.min(Math.floor(limit as number), maxLimit)
      : defaultLimit;
  return { page: safePage, limit: safeLimit, skip: (safePage - 1) * safeLimit };
}

function buildCreatedAtRange(from?: string, to?: string) {
  const range: { gte?: Date; lte?: Date } = {};
  if (from) {
    const cleanFrom = from.trim();
    const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(cleanFrom) ? `${cleanFrom}T00:00:00.000Z` : cleanFrom);
    if (Number.isNaN(d.getTime())) {
      throw new BadRequestException('from must be a valid ISO date or YYYY-MM-DD');
    }
    range.gte = d;
  }
  if (to) {
    const cleanTo = to.trim();
    const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(cleanTo) ? `${cleanTo}T23:59:59.999Z` : cleanTo);
    if (Number.isNaN(d.getTime())) {
      throw new BadRequestException('to must be a valid ISO date or YYYY-MM-DD');
    }
    range.lte = d;
  }
  return Object.keys(range).length > 0 ? range : undefined;
}

@Injectable()
export class AdminService implements OnModuleInit {
  private readonly logger = new Logger(AdminService.name);
  private categoriesCache: { data: any[]; expiresAt: number } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(VIDEO_PROVIDER_TOKEN)
    private readonly videoProvider: IVideoProviderService,
    private readonly chatService: ChatService,
    @Optional() private readonly storageService?: StorageService,
    @Optional() private readonly mailerService?: MailerService,
  ) {}

  async onModuleInit(): Promise<void> {
    if (!this.storageService || !this.prisma?.user?.findMany) return;
    try {
      const referencedUsers = await this.prisma.user.findMany({
        where: { avatarUrl: { startsWith: '/uploads/avatars/' } },
        select: { avatarUrl: true },
      });
      const activeUrls = new Set<string>(
        referencedUsers
          .map((u: any) => u?.avatarUrl)
          .filter((url: unknown): url is string => typeof url === 'string' && url.length > 0),
      );
      const purged = await this.storageService.purgeUnreferencedPublicAvatars(activeUrls);
      if (purged > 0) {
        this.logger.log(`Cleaned up ${purged} unreferenced public avatar file(s) at startup.`);
      }
    } catch (err: any) {
      this.logger.warn(`Startup avatar orphan cleanup skipped: ${err?.message || err}`);
    }
  }

  async getDashboardOverview() {
    const [
      totalUsers,
      totalStreamers,
      activeLiveStreams,
      totalStreams,
      openReports,
      pendingKyc,
      pendingDeletions,
      pendingAvatarRequests,
      successfulTopupsCount,
      platformWalletCoins,
    ] = await Promise.all([
      this.prisma.user.count().catch(() => 0),
      this.prisma.streamerProfile.count({ where: { kycStatus: 'APPROVED' } }).catch(() => 0),
      this.prisma.stream.count({ where: { status: StreamStatus.LIVE } }).catch(() => 0),
      this.prisma.stream.count().catch(() => 0),
      this.prisma.report.count({ where: { status: 'OPEN' } }).catch(() => 0),
      this.prisma.streamerProfile.count({ where: { kycStatus: 'PENDING' } }).catch(() => 0),
      this.prisma.user.count({ where: { status: UserStatus.DELETION_REQUESTED, deletedAt: null } }).catch(() => 0),
      (this.prisma as any).avatarChangeRequest
        ?.count?.({ where: { status: 'PENDING' } })
        .catch(() => 0) ?? Promise.resolve(0),
      this.prisma.walletTopupOrder
        ?.count({
          where: {
            status: PaymentStatus.SUCCESS,
            OR: [{ failureReason: null }, { failureReason: { not: 'REFUNDED' } }],
          },
        })
        .catch(() => 0) ?? Promise.resolve(0),
      this.prisma.userWallet
        ?.aggregate({ _sum: { balanceCoins: true } })
        .then((r) => r._sum.balanceCoins || 0)
        .catch(() => 0) ?? Promise.resolve(0),
    ]);

    return {
      totalUsers,
      totalStreamers,
      activeLiveStreams,
      totalStreams,
      openReports,
      pendingKyc,
      pendingDeletions,
      pendingAvatarRequests,
      successfulTopupsCount,
      platformWalletCoins,
    };
  }

  async searchUsers(query?: string, role?: UserRole, status?: UserStatus) {
    if (role && !Object.values(UserRole).includes(role)) throw new BadRequestException('Invalid role filter');
    if (status && !Object.values(UserStatus).includes(status)) throw new BadRequestException('Invalid status filter');
    if (query !== undefined && (typeof query !== 'string' || query.length > 100)) {
      throw new BadRequestException('query must be a string of at most 100 characters');
    }
    const where: any = {};
    if (role) where.role = role;
    if (status) where.status = status;
    if (query) {
      where.OR = [
        { name: { contains: query, mode: 'insensitive' } },
        { email: { contains: query, mode: 'insensitive' } },
      ];
    }

    return this.prisma.user.findMany({
      where,
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        status: true,
        isEmailVerified: true,
        isTwoFactorEnabled: true,
        deletionRequestedAt: true,
        deletedAt: true,
        createdAt: true,
        wallet: {
          select: {
            balanceCoins: true,
            purchasedCoins: true,
            bonusCoins: true,
            lifetimeEarned: true,
            lifetimeSpent: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async updateUserStatus(userId: string, status: UserStatus, adminId: string, adminEmail: string, reason?: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');

    if (user.deletedAt) {
      throw new BadRequestException('Account has already been permanently anonymized and cannot be modified');
    }

    if (user.role === UserRole.ADMIN) {
      throw new BadRequestException('Cannot modify status of another administrator');
    }

    // B-23: If banning or suspending, force-end any active broadcasts immediately
    if (status === UserStatus.BANNED || status === UserStatus.SUSPENDED) {
      try {
        const activeStreams = await this.prisma.stream.findMany({
          where: {
            streamerId: userId,
            status: { in: [StreamStatus.LIVE, StreamStatus.RECONNECTING_GRACE_PERIOD] },
          },
        });
        for (const st of activeStreams) {
          await this.videoProvider.endRoom(st.id).catch(() => {});
          await finalizeStreamRecord(this.prisma as any, st);
        }
      } catch (err: any) {
        this.logger.error(`Error terminating active streams for banned user ${userId}: ${err.message}`);
      }
    }

    const updated = await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: {
          status,
          ...(status === UserStatus.ACTIVE ? { deletionRequestedAt: null } : {}),
        },
      }),
      this.prisma.auditLog.create({
        data: {
          actorId: adminId,
          actorEmail: adminEmail,
          action: `USER_STATUS_${status}`,
          targetResource: `User:${userId}`,
          details: { previousStatus: user.status, newStatus: status, reason },
        },
      }),
    ]);

    dbActivity.bumpPublicPanditsVersion();
    return { message: `User status changed to ${status}`, user: updated[0] };
  }

  async getLiveStreamsMonitor() {
    return this.prisma.stream.findMany({
      where: { status: { in: [StreamStatus.LIVE, StreamStatus.RECONNECTING_GRACE_PERIOD] } },
      include: {
        streamer: { select: { id: true, name: true, email: true, avatarUrl: true } },
        category: true,
      },
      orderBy: { startedAt: 'desc' },
    });
  }

  async forceEndStream(streamId: string, adminId: string, adminEmail: string) {
    const stream = await this.prisma.stream.findUnique({ where: { id: streamId } });
    if (!stream) throw new NotFoundException('Stream not found');

    // A kill switch must not claim success while the media room is still running: report the real result.
    const roomClosed = await this.videoProvider.endRoom(stream.id);

    const { durationSeconds: duration } = await finalizeStreamRecord(this.prisma as any, stream);
    await this.prisma.auditLog.create({
      data: {
        actorId: adminId,
        actorEmail: adminEmail,
        action: 'ADMIN_FORCE_END_STREAM',
        targetResource: `Stream:${streamId}`,
        details: { durationSeconds: duration, peakViewers: stream.peakViewers, roomClosed },
      },
    });

    return roomClosed
      ? { message: 'Stream forcibly terminated.', roomClosed: true }
      : {
          message:
            'Stream marked ended, but LiveKit did not confirm closing the media room. It will be cleaned up automatically within a minute; check LiveKit if the broadcast is still visible.',
          roomClosed: false,
        };
  }

  async getAuditLogs(limit = 100) {
    return this.prisma.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(Math.floor(Number(limit)) || 100, 1), 500),
    });
  }

  // --- Category Management ---
  async getCategories() {
    const now = Date.now();
    if (this.categoriesCache && now < this.categoriesCache.expiresAt) {
      return this.categoriesCache.data;
    }
    const categories = await this.prisma.streamCategory.findMany({ orderBy: { displayOrder: 'asc' } });
    this.categoriesCache = { data: categories, expiresAt: now + CATEGORY_CACHE_TTL_MS };
    return categories;
  }

  async createCategory(name: string, slug: string, displayOrder = 0) {
    const created = await this.prisma.streamCategory.create({
      data: { name, slug, displayOrder },
    });
    this.categoriesCache = null;
    return created;
  }

  async updateCategory(id: string, name: string, displayOrder?: number, isActive?: boolean) {
    const updated = await this.prisma.streamCategory.update({
      where: { id },
      data: {
        name,
        displayOrder: displayOrder ?? undefined,
        isActive: isActive ?? undefined,
      },
    });
    this.categoriesCache = null;
    return updated;
  }

  // --- Chat Word Filter Management ---
  async getWordFilters() {
    return this.prisma.chatWordFilter.findMany({ orderBy: { createdAt: 'desc' } });
  }

  async addWordFilter(word: string, severity = 'HIGH') {
    const row = await this.prisma.chatWordFilter.upsert({
      where: { word: word.toLowerCase().trim() },
      update: { isActive: true, severity },
      create: { word: word.toLowerCase().trim(), severity, isActive: true },
    });
    await this.chatService.reloadWordFilter();
    return row;
  }

  async removeWordFilter(id: string) {
    const row = await this.prisma.chatWordFilter.delete({ where: { id } });
    await this.chatService.reloadWordFilter();
    return row;
  }

  // --- CMS Static Pages ---
  async getStaticPage(slug: string) {
    const page = await this.prisma.staticPage.findUnique({ where: { slug } });
    if (!page) throw new NotFoundException(`Static page '${slug}' not found`);
    return page;
  }

  private cleanHtml(html: string): string {
    if (!html) return '';
    return html
      .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
      .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, '')
      .replace(/<object\b[^<]*(?:(?!<\/object>)<[^<]*)*<\/object>/gi, '')
      .replace(/<embed\b[^<]*(?:(?!<\/embed>)<[^<]*)*<\/embed>/gi, '')
      .replace(/\s*on\w+\s*=\s*(['"][^'"]*['"]|[^\s>]+)/gi, '')
      .replace(/href\s*=\s*(['"])\s*javascript:[^'"]*\1/gi, 'href="#"');
  }

  async updateStaticPage(slug: string, title: string, contentHtml: string) {
    const safeHtml = this.cleanHtml(contentHtml);
    return this.prisma.staticPage.upsert({
      where: { slug },
      update: { title, contentHtml: safeHtml },
      create: { slug, title, contentHtml: safeHtml },
    });
  }

  // --- Occasion Announcement Banner CMS ---
  async getBannerConfig() {
    try {
      const row = await this.prisma.staticPage.findUnique({
        where: { slug: 'announcement-banner' },
      });
      if (!row) {
        return {
          enabled: false,
          occasion: 'Deepotsav',
          message: 'Join the Grand Deepotsav Mahotsav & Live Ganga Aarti from Bharat\'s sacred ghats',
          mobileMessage: 'Live Aarti from sacred ghats',
          ctaText: 'Watch Live Aarti',
          ctaLink: '/#live-section',
          gradient: 'amber-orange',
        };
      }
      const data = JSON.parse(row.contentHtml);
      return {
        enabled: Boolean(data.enabled),
        occasion: data.occasion || row.title || 'Deepotsav',
        message: data.message || '',
        mobileMessage: data.mobileMessage || '',
        ctaText: data.ctaText || 'Watch Live Aarti',
        ctaLink: data.ctaLink || '/#live-section',
        gradient: data.gradient || 'amber-orange',
        updatedAt: row.updatedAt,
      };
    } catch {
      return {
        enabled: false,
        occasion: 'Deepotsav',
        message: 'Join the Grand Deepotsav Mahotsav & Live Ganga Aarti from Bharat\'s sacred ghats',
        mobileMessage: 'Live Aarti from sacred ghats',
        ctaText: 'Watch Live Aarti',
        ctaLink: '/#live-section',
        gradient: 'amber-orange',
      };
    }
  }

  async updateBannerConfig(dto: {
    enabled: boolean;
    occasion?: string;
    message?: string;
    mobileMessage?: string;
    ctaText?: string;
    ctaLink?: string;
    gradient?: string;
  }) {
    const payload = {
      enabled: Boolean(dto.enabled),
      occasion: dto.occasion || 'Special Occasion',
      message: dto.message || '',
      mobileMessage: dto.mobileMessage || '',
      ctaText: dto.ctaText || 'Watch Now',
      ctaLink: dto.ctaLink || '/#live-section',
      gradient: dto.gradient || 'amber-orange',
    };

    const row = await this.prisma.staticPage.upsert({
      where: { slug: 'announcement-banner' },
      update: {
        title: payload.occasion,
        contentHtml: JSON.stringify(payload),
      },
      create: {
        slug: 'announcement-banner',
        title: payload.occasion,
        contentHtml: JSON.stringify(payload),
      },
    });

    return {
      ...payload,
      updatedAt: row.updatedAt,
    };
  }

  // --- Dakshina Offerings Oversight (DakshinaOffering table - devotee dakshina payments during streams. Email is masked at this layer for privacy.) ---
  async getPoojaBookings(status?: string, page = 1, limit = 50) {
    if (status && !['ALL', 'PENDING', 'SUCCESS', 'FAILED'].includes(status)) {
      throw new BadRequestException('status must be ALL, PENDING, SUCCESS or FAILED');
    }
    page = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1;
    limit = Number.isFinite(limit) && limit >= 1 ? Math.min(Math.floor(limit), 200) : 50;
    const where: any = { status: 'SUCCESS' };
    if (status && status !== 'ALL') {
      where.status = status;
    } else {
      // Show all statuses for admin overview
      delete where.status;
    }

    const skip = (page - 1) * limit;

    const [offerings, total] = await Promise.all([
      this.prisma.dakshinaOffering.findMany({
        where,
        include: {
          stream: {
            select: {
              id: true,
              title: true,
              streamer: {
                select: { id: true, name: true, email: true },
              },
            },
          },
          devotee: {
            select: { id: true, name: true, email: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.dakshinaOffering.count({ where }),
    ]);

    return {
      data: offerings.map((o) => ({
        id: o.id,
        devoteeName: o.devoteeName,
        devoteeEmail: o.devotee?.email ? maskEmail(o.devotee.email) : null,
        gotra: o.gotra || null,
        panditName: o.stream?.streamer?.name || null,
        panditEmail: o.stream?.streamer?.email || null,
        streamTitle: o.stream?.title || null,
        coins: o.coins || 0,
        amount: o.amount ? Number(o.amount) : null,
        prayerMessage: o.prayerMessage || null,
        status: o.status,
        provider: o.provider,
        createdAt: o.createdAt,
        updatedAt: o.updatedAt,
      })),
      total,
      page,
      limit,
    };
  }

  // --- Pandit earnings ledger ---
  // Single source of truth = StreamerEarning (Dakshina + watch-time), the same table the pandit's own
  // earnings page uses, converted with the shared economy helpers (150 coins = Rs100, 85% pandit share).
  async getDakshinaLedger() {
    const [groups, payoutGroups] = await Promise.all([
      this.prisma.streamerEarning.groupBy({
        by: ['streamerId'],
        _sum: { coins: true },
        _count: { _all: true },
        _max: { createdAt: true },
      }),
      this.prisma.panditPayout.groupBy({
        by: ['streamerId'],
        _sum: { coins: true, netPaise: true },
        _max: { paidAt: true },
      }),
    ]);

    const payoutMap = new Map(
      payoutGroups.map((pg) => [
        pg.streamerId,
        {
          paidCoins: pg._sum.coins || 0,
          paidNetPaise: pg._sum.netPaise || 0,
          lastPaidAt: pg._max.paidAt || null,
        },
      ]),
    );

    const allStreamerIds = Array.from(
      new Set([...groups.map((g) => g.streamerId), ...payoutGroups.map((pg) => pg.streamerId)]),
    );

    const users = allStreamerIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: allStreamerIds } },
          select: { id: true, name: true, email: true, avatarUrl: true, status: true, deletedAt: true },
        })
      : [];
    const byId = new Map(users.map((u) => [u.id, u]));

    const ledger = groups
      .map((g) => {
        const u = byId.get(g.streamerId);
        const earnedCoins = g._sum.coins || 0;
        const payout = payoutMap.get(g.streamerId);
        const paidCoins = payout?.paidCoins || 0;
        const dueCoins = Math.max(0, earnedCoins - paidCoins);
        const earnedBreakdown = calculateCoinEarningsBreakdown(earnedCoins);
        const dueBreakdown = calculateCoinEarningsBreakdown(dueCoins);
        // Net figures use the same cumulative rule as recordPayout, so earned = paid + due exactly.
        const netPaiseOf = (c: number) => Math.round(calculateCoinEarningsBreakdown(c).netInr * 100);
        const paidNetPaise = netPaiseOf(paidCoins);
        const dueNetPaise = Math.max(0, netPaiseOf(earnedCoins) - paidNetPaise);
        return {
          panditId: g.streamerId,
          panditName: u?.name || 'Unknown',
          panditEmail: u?.email || '',
          panditAvatarUrl: u?.avatarUrl || null,
          panditStatus: (u as any)?.status ?? null,
          panditDeletedAt: (u as any)?.deletedAt ?? null,
          earnedCoins,
          paidCoins,
          dueCoins,
          transactionCount: g._count._all,
          lastDakshinaAt: g._max.createdAt || null,
          lastPaidAt: payout?.lastPaidAt || null,
          // Earned breakdown
          grossInr: earnedBreakdown.grossInr,
          platformFeeInr: earnedBreakdown.platformFeeInr,
          totalInr: earnedBreakdown.netInr,  // kept for CSV backward-compat
          // Due breakdown (the real "how much to pay now")
          dueGrossInr: dueBreakdown.grossInr,
          duePlatformFeeInr: dueBreakdown.platformFeeInr,
          dueNetInr: dueNetPaise / 100,
          // Paid breakdown
          paidNetInr: paidNetPaise / 100,
        };
      })
      .sort((x, y) => y.dueCoins - x.dueCoins);

    const platformTotalCoins = ledger.reduce((acc, p) => acc + p.earnedCoins, 0);
    const platformPaidCoins = ledger.reduce((acc, p) => acc + p.paidCoins, 0);
    const platformDueCoins = ledger.reduce((acc, p) => acc + p.dueCoins, 0);
    const platformTotalTransactions = ledger.reduce((acc, p) => acc + p.transactionCount, 0);
    const platformBreakdown = calculateCoinEarningsBreakdown(platformTotalCoins);

    return {
      ledger,
      platformTotalCoins,
      platformPaidCoins,
      platformDueCoins,
      platformGrossInr: platformBreakdown.grossInr,
      platformFeeInr: platformBreakdown.platformFeeInr,
      platformTotalInr: ledger.reduce((acc, p) => acc + p.totalInr, 0),
      platformDueNetInr: Math.round(ledger.reduce((acc, p) => acc + p.dueNetInr * 100, 0)) / 100,
      platformTotalTransactions,
    };
  }

  // --- Payout Settlement ---
  async recordPayout(
    streamerId: string,
    coins: number,
    periodTo: string,
    reference: string,
    paidById: string,
    paidByEmail: string,
    periodFrom?: string,
    method?: string,
    note?: string,
  ) {
    // Validate pandit exists
    const pandit = await this.prisma.user.findUnique({ where: { id: streamerId }, select: { id: true, name: true } });
    if (!pandit) throw new NotFoundException('Pandit not found');

    // Validate admin/payer exists
    const payer = await this.prisma.user.findUnique({ where: { id: paidById }, select: { id: true } });
    if (!payer) throw new NotFoundException('Admin account not found');

    if (!Number.isInteger(coins) || coins <= 0) throw new BadRequestException('coins must be a positive integer');
    if (periodFrom && Number.isNaN(new Date(periodFrom).getTime())) throw new BadRequestException('periodFrom is not a valid date');
    if (Number.isNaN(new Date(periodTo).getTime())) throw new BadRequestException('periodTo is not a valid date');

    let payout: any;
    let breakdown = calculateCoinEarningsBreakdown(coins);
    let dueAfter = 0;
    try {
      payout = await this.prisma.$transaction(async (tx) => {
        // Serialise concurrent payouts for the same pandit: without this lock two requests can both read the
        // same "due" figure and together settle more than was earned.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'pandit-payout:' + streamerId}))`;

        const [earnedAgg, paidAgg] = await Promise.all([
          tx.streamerEarning.aggregate({ where: { streamerId }, _sum: { coins: true } }),
          tx.panditPayout.aggregate({ where: { streamerId }, _sum: { coins: true } }),
        ]);
        const earnedCoins = earnedAgg._sum.coins || 0;
        const paidCoins = paidAgg._sum.coins || 0;
        const dueCoins = Math.max(0, earnedCoins - paidCoins);
        if (coins > dueCoins) {
          throw new BadRequestException(
            `Cannot settle ${coins} coins: only ${dueCoins} coins are currently outstanding for this pandit (earned ${earnedCoins}, already paid ${paidCoins}).`,
          );
        }

        breakdown = calculateCoinEarningsBreakdown(coins);
        // Net paid is the difference of the cumulative net before/after this payout, so any number of part-payments
        // always adds up to exactly the net earned (no per-payout rounding drift; 1-coin payouts can't overpay).
        const netPaiseOf = (c: number) => Math.round(calculateCoinEarningsBreakdown(c).netInr * 100);
        const netPaise = netPaiseOf(paidCoins + coins) - netPaiseOf(paidCoins);
        dueAfter = dueCoins - coins;

        const p = await tx.panditPayout.create({
          data: {
            streamerId,
            coins,
            netPaise,
            periodFrom: periodFrom ? new Date(periodFrom) : null,
            periodTo: new Date(periodTo),
            method: method || null,
            reference,
            note: note || null,
            paidById,
            paidAt: new Date(),
          },
        });

        await tx.auditLog.create({
          data: {
            actorId: paidById,
            actorEmail: paidByEmail,
            action: 'RECORD_PANDIT_PAYOUT',
            targetResource: `User:${streamerId}`,
            details: {
              panditName: pandit.name,
              coins,
              netInr: netPaise / 100,
              grossInr: breakdown.grossInr,
              reference,
              method: method || null,
              periodTo,
              note: note || null,
            },
          },
        });

        return p;
      });
    } catch (err: any) {
      // Prisma unique constraint: same streamer + reference already recorded
      if (err?.code === 'P2002') {
        throw new BadRequestException(
          `A payout with reference "${reference}" already exists for this pandit. Use a unique transaction ID.`,
        );
      }
      throw err;
    }

    return {
      ...payout,
      netInr: payout.netPaise / 100,
      grossInr: breakdown.grossInr,
      dueCoinsAfter: dueAfter,
    };
  }

  // --- List payouts for a specific pandit ---
  async getPanditPayouts(streamerId: string) {
    const pandit = await this.prisma.user.findUnique({ where: { id: streamerId }, select: { id: true, name: true } });
    if (!pandit) throw new NotFoundException('Pandit not found');

    const payouts = await this.prisma.panditPayout.findMany({
      where: { streamerId },
      include: {
        paidBy: { select: { name: true, email: true } },
      },
      orderBy: { paidAt: 'desc' },
    });

    return payouts.map((p) => ({
      id: p.id,
      coins: p.coins,
      netInr: p.netPaise / 100,
      periodFrom: p.periodFrom,
      periodTo: p.periodTo,
      method: p.method,
      reference: p.reference,
      note: p.note,
      paidAt: p.paidAt,
      paidBy: p.paidBy ? `${p.paidBy.name} (${p.paidBy.email})` : null,
    }));
  }

  // --- Delete Category ---
  async deleteCategory(id: string, adminId?: string, adminEmail?: string) {
    // Verify no active streams use this category before deletion
    const usageCount = await this.prisma.stream.count({ where: { categoryId: id } });
    if (usageCount > 0) {
      throw new BadRequestException(
        `Cannot delete category: ${usageCount} stream(s) are assigned to it. Reassign or archive them first.`,
      );
    }
    const deleted = await this.prisma.streamCategory.delete({ where: { id } });
    this.categoriesCache = null;
    if (adminId && adminEmail) {
      await this.prisma.auditLog.create({
        data: {
          actorId: adminId,
          actorEmail: adminEmail,
          action: 'DELETE_STREAM_CATEGORY',
          targetResource: `StreamCategory:${id}`,
          details: { name: (deleted as any).name ?? null },
        },
      });
    }
    return deleted;
  }

  // --- Pandit Management & Special Badges ---
  async getPanditsList() {
    const streamers = await this.prisma.streamerProfile.findMany({
      where: {
        kycStatus: KycStatus.APPROVED,
        user: { deletedAt: null },
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            avatarUrl: true,
            role: true,
            status: true,
            deletionRequestedAt: true,
            deletedAt: true,
            createdAt: true,
          },
        },
        _count: {
          select: {
            followers: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const userIds = streamers.map((s) => s.userId);
    const streamCounts = userIds.length
      ? await this.prisma.stream.groupBy({
          by: ['streamerId'],
          where: { streamerId: { in: userIds } },
          _count: { id: true },
        })
      : [];

    const streamCountMap = new Map<string, number>();
    for (const sc of streamCounts) {
      streamCountMap.set(sc.streamerId, sc._count.id);
    }

    const pendingAvatarUserIds = new Set<string>();
    const avatarDelegate = (this.prisma as any).avatarChangeRequest;
    if (userIds.length > 0 && avatarDelegate?.findMany) {
      try {
        const pendingRows = await avatarDelegate.findMany({
          where: { userId: { in: userIds }, status: 'PENDING' },
          select: { userId: true },
        });
        for (const row of pendingRows || []) {
          if (row?.userId) pendingAvatarUserIds.add(row.userId);
        }
      } catch {
        // Safe fallback if AvatarChangeRequest table isn't migrated yet or mock omits delegate
      }
    }

    return streamers.map((s) => ({
      id: s.id,
      userId: s.userId,
      slug: (s as any).slug ?? null,
      name: s.user.name,
      email: s.user.email,
      avatarUrl: s.user.avatarUrl,
      role: s.user.role,
      status: s.user.status,
      deletionRequestedAt: (s.user as any).deletionRequestedAt ?? null,
      deletedAt: (s.user as any).deletedAt ?? null,
      bio: s.bio,
      languages: s.languages,
      specialties: s.specialties,
      kycStatus: s.kycStatus,
      isVerifiedBadge: s.isVerifiedBadge,
      hasSpecialBadge: s.hasSpecialBadge,
      specialBadgeTitle: s.specialBadgeTitle || 'आचार्य रत्न',
      hasPendingAvatarRequest: pendingAvatarUserIds.has(s.userId),
      kycDocuments: Array.isArray((s as any).kycDocuments)
        ? (s as any).kycDocuments
            .filter((d: any) => typeof d?.storageKey === 'string' && d.storageKey.startsWith(`kyc/${s.userId}_`))
            .map((d: any) => ({
              documentType: typeof d.documentType === 'string' ? d.documentType : 'KYC',
              storageKey: d.storageKey,
            }))
        : [],
      followerCount: s._count?.followers ?? s.followerCount,
      totalStreams: streamCountMap.get(s.userId) || 0,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
    }));
  }

  async toggleSpecialBadge(
    profileId: string,
    hasSpecialBadge: boolean,
    specialBadgeTitle?: string,
    adminId?: string,
    adminEmail?: string,
  ) {
    const profile = await this.prisma.streamerProfile.findUnique({
      where: { id: profileId },
      include: { user: true },
    });
    if (!profile) throw new NotFoundException('Pandit profile not found');

    const updated = await this.prisma.streamerProfile.update({
      where: { id: profileId },
      data: {
        hasSpecialBadge,
        specialBadgeTitle: specialBadgeTitle !== undefined ? specialBadgeTitle : profile.specialBadgeTitle,
      },
    });

    if (adminId && adminEmail) {
      await this.prisma.auditLog.create({
        data: {
          actorId: adminId,
          actorEmail: adminEmail,
          action: hasSpecialBadge ? 'GRANT_PANDIT_SPECIAL_BADGE' : 'REVOKE_PANDIT_SPECIAL_BADGE',
          targetResource: `StreamerProfile:${profileId}`,
          details: {
            panditName: profile.user.name,
            hasSpecialBadge,
            specialBadgeTitle: updated.specialBadgeTitle,
          },
        },
      });
    }

    dbActivity.bumpPublicPanditsVersion();
    return updated;
  }

  async toggleVerifiedBadge(
    profileId: string,
    isVerifiedBadge: boolean,
    adminId?: string,
    adminEmail?: string,
  ) {
    const profile = await this.prisma.streamerProfile.findUnique({
      where: { id: profileId },
      include: { user: true },
    });
    if (!profile) throw new NotFoundException('Pandit profile not found');

    if (isVerifiedBadge && profile.kycStatus !== KycStatus.APPROVED) {
      throw new BadRequestException('Approve the Pandit KYC application before awarding a verified badge');
    }

    let promotedAvatar: { storageKey: string; publicUrl: string } | null = null;
    if (isVerifiedBadge && this.storageService && shouldPopulateAvatarFromKyc(profile.user?.avatarUrl)) {
      const kycPhotoKey = resolveKycPhotographKey(profile.kycDocuments, profile.userId);
      if (kycPhotoKey) {
        try {
          promotedAvatar = await this.storageService.promotePrivateImageToPublicAvatar(
            kycPhotoKey,
            'kyc',
            profile.userId,
          );
        } catch (err: any) {
          this.logger.warn(
            `Failed to promote KYC photo during badge verify for [${profile.userId}]: ${err?.message || err}`,
          );
        }
      }
    }

    let updated: any;
    try {
      updated = await this.prisma.streamerProfile.update({
        where: { id: profileId },
        data: {
          isVerifiedBadge,
        },
      });
      if (promotedAvatar?.publicUrl) {
        await this.prisma.user.update({
          where: { id: profile.userId },
          data: { avatarUrl: promotedAvatar.publicUrl },
        });
      }
    } catch (err) {
      if (promotedAvatar?.storageKey && this.storageService) {
        await this.storageService.deleteFile(promotedAvatar.storageKey).catch(() => {});
      }
      throw err;
    }

    if (adminId && adminEmail) {
      await this.prisma.auditLog.create({
        data: {
          actorId: adminId,
          actorEmail: adminEmail,
          action: isVerifiedBadge ? 'GRANT_PANDIT_VERIFIED_BADGE' : 'REVOKE_PANDIT_VERIFIED_BADGE',
          targetResource: `StreamerProfile:${profileId}`,
          details: {
            panditName: profile.user.name,
            isVerifiedBadge,
            ...(promotedAvatar ? { promotedAvatarUrl: promotedAvatar.publicUrl } : {}),
          },
        },
      });
    }

    dbActivity.bumpPublicPanditsVersion();
    return updated;
  }

  // --- Pandit Pending Deletion Requests & Approval (gated by dueCoins === 0) ---
  async getPendingDeletionRequests() {
    const pendingUsers = await this.prisma.user.findMany({
      where: {
        status: UserStatus.DELETION_REQUESTED,
        deletedAt: null,
      },
      include: {
        streamerProfile: true,
        wallet: true,
      },
      orderBy: { deletionRequestedAt: 'asc' },
    });

    if (pendingUsers.length === 0) {
      return [];
    }

    const userIds = pendingUsers.map((u) => u.id);
    const [earnedGroups, payoutGroups] = await Promise.all([
      this.prisma.streamerEarning.groupBy({
        by: ['streamerId'],
        where: { streamerId: { in: userIds } },
        _sum: { coins: true },
      }),
      this.prisma.panditPayout.groupBy({
        by: ['streamerId'],
        where: { streamerId: { in: userIds } },
        _sum: { coins: true },
      }),
    ]);

    const earnedMap = new Map<string, number>();
    for (const g of earnedGroups) earnedMap.set(g.streamerId, g._sum.coins || 0);

    const paidMap = new Map<string, number>();
    for (const pg of payoutGroups) paidMap.set(pg.streamerId, pg._sum.coins || 0);

    const netPaiseOf = (c: number) => Math.round(calculateCoinEarningsBreakdown(c).netInr * 100);

    return pendingUsers.map((u) => {
      const earnedCoins = earnedMap.get(u.id) || 0;
      const paidCoins = paidMap.get(u.id) || 0;
      const dueCoins = Math.max(0, earnedCoins - paidCoins);
      const dueNetPaise = Math.max(0, netPaiseOf(earnedCoins) - netPaiseOf(paidCoins));
      const dueBreakdown = calculateCoinEarningsBreakdown(dueCoins);

      return {
        userId: u.id,
        name: u.name,
        email: u.email,
        avatarUrl: u.avatarUrl,
        role: u.role,
        status: u.status,
        deletionRequestedAt: (u as any).deletionRequestedAt ?? u.updatedAt,
        createdAt: u.createdAt,
        streamerProfileId: u.streamerProfile?.id ?? null,
        slug: (u.streamerProfile as any)?.slug ?? null,
        kycStatus: u.streamerProfile?.kycStatus ?? null,
        earnedCoins,
        paidCoins,
        dueCoins,
        dueGrossInr: dueBreakdown.grossInr,
        dueNetInr: dueNetPaise / 100,
        walletBalanceCoins: u.wallet?.balanceCoins || 0,
        walletPurchasedCoins: u.wallet?.purchasedCoins || 0,
        walletBonusCoins: u.wallet?.bonusCoins || 0,
      };
    });
  }

  async approvePanditDeletion(userId: string, adminId: string, adminEmail: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { streamerProfile: true, wallet: true },
    });
    if (!user) throw new NotFoundException('User not found');
    if (user.deletedAt) throw new BadRequestException('User account has already been permanently erased');
    if (user.status !== UserStatus.DELETION_REQUESTED) {
      throw new BadRequestException('User does not have a pending account deletion request');
    }

    if (user.role === UserRole.ADMIN) {
      const activeAdmins = await this.prisma.user.count({
        where: {
          role: UserRole.ADMIN,
          deletedAt: null,
          status: { not: UserStatus.DELETION_REQUESTED },
        },
      });
      if (activeAdmins < 1) {
        throw new ForbiddenException('Cannot delete the last remaining platform administrator');
      }
    }

    // Close any broadcasting streams before entering DB transaction (LiveKit endRoom is a network call)
    const activeBroadcasts = await this.prisma.stream.findMany({
      where: {
        streamerId: userId,
        status: { in: [StreamStatus.LIVE, StreamStatus.RECONNECTING_GRACE_PERIOD] },
      },
    });
    for (const st of activeBroadcasts) {
      await this.videoProvider.endRoom(st.id).catch(() => {});
      await finalizeStreamRecord(this.prisma as any, st);
    }

    const { kycKeys } = await this.prisma.$transaction(async (tx) => {
      // Serialize with recordPayout using the exact same advisory lock key so payout settlement
      // and deletion approval never race each other.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'pandit-payout:' + userId}))`;

      const txUser = await tx.user.findUnique({
        where: { id: userId },
        include: { streamerProfile: true, wallet: true },
      });
      if (!txUser || txUser.deletedAt || txUser.status !== UserStatus.DELETION_REQUESTED) {
        throw new BadRequestException('Pending deletion request is no longer active');
      }

      const [earnedAgg, paidAgg] = await Promise.all([
        tx.streamerEarning.aggregate({ where: { streamerId: userId }, _sum: { coins: true } }),
        tx.panditPayout.aggregate({ where: { streamerId: userId }, _sum: { coins: true } }),
      ]);
      const earnedCoins = earnedAgg._sum.coins || 0;
      const paidCoins = paidAgg._sum.coins || 0;
      const dueCoins = Math.max(0, earnedCoins - paidCoins);

      if (dueCoins > 0) {
        const netPaiseOf = (c: number) => Math.round(calculateCoinEarningsBreakdown(c).netInr * 100);
        const dueNetInr = Math.max(0, netPaiseOf(earnedCoins) - netPaiseOf(paidCoins)) / 100;
        throw new BadRequestException(
          `Cannot approve deletion while ${dueCoins.toLocaleString()} coins (₹${dueNetInr.toFixed(2)} net) of pandit payout remain unsettled. Settle all dues first.`,
        );
      }

      await tx.stream.updateMany({
        where: { streamerId: userId, status: StreamStatus.SCHEDULED },
        data: { status: StreamStatus.CANCELLED, endedAt: new Date() },
      });

      return performAccountErasureTx(tx, {
        user: txUser,
        actorId: adminId,
        actorEmail: adminEmail,
        action: 'ADMIN_APPROVED_PANDIT_DELETION',
        reason: 'Admin-approved pandit DPDP deletion after payout settlement',
        extraDetails: { earnedCoins, paidCoins, dueCoins: 0 },
      });
    });

    await deleteKycFilesBestEffort(kycKeys, this.storageService, this.logger, userId);
    dbActivity.bumpPublicStreamsVersion();
    dbActivity.bumpPublicPanditsVersion();
    dbActivity.markRemindersDirty();

    return {
      message: 'Pandit account deletion approved and permanently erased under DPDP Act 2023.',
      userId,
      dueCoins: 0,
    };
  }

  async rejectPanditDeletion(userId: string, adminId: string, adminEmail: string, reason?: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true, status: true, deletedAt: true },
    });
    if (!user) throw new NotFoundException('User not found');
    if (user.deletedAt) throw new BadRequestException('User account has already been permanently erased');
    if (user.status !== UserStatus.DELETION_REQUESTED) {
      throw new BadRequestException('User does not have a pending deletion request');
    }

    const cleanReason = typeof reason === 'string' && reason.trim() ? reason.trim().slice(0, 255) : 'Restored by administrator';

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: {
          status: UserStatus.ACTIVE,
          deletionRequestedAt: null,
        },
      }),
      this.prisma.auditLog.create({
        data: {
          actorId: adminId,
          actorEmail: adminEmail,
          action: 'ADMIN_REJECTED_DELETION_REQUEST',
          targetResource: `User:${userId}`,
          details: {
            panditName: user.name,
            reason: cleanReason,
          },
        },
      }),
    ]);

    dbActivity.bumpPublicStreamsVersion();
    dbActivity.bumpPublicPanditsVersion();
    return {
      message: 'Account deletion request cancelled and account restored to active status.',
      userId,
    };
  }

  // --- Admin Coin Purchases Log (WalletTopupOrder) ---
  async getCoinPurchases(params: {
    status?: string;
    query?: string;
    from?: string;
    to?: string;
    page?: number;
    limit?: number;
  } = {}) {
    const rawStatus = params.status || 'ALL';
    if (!COIN_PURCHASE_STATUSES.includes(rawStatus as any)) {
      throw new BadRequestException('status must be ALL, PENDING, SUCCESS, FAILED or REFUNDED');
    }
    if (params.query !== undefined && (typeof params.query !== 'string' || params.query.length > 100)) {
      throw new BadRequestException('query must be a string of at most 100 characters');
    }

    const { page, limit, skip } = normalizePageLimit(params.page, params.limit, 50, 200);
    const createdAt = buildCreatedAtRange(params.from, params.to);
    const cleanQuery = params.query?.trim();

    const baseWhere: any = {};
    if (createdAt) baseWhere.createdAt = createdAt;
    if (cleanQuery) {
      baseWhere.OR = [
        { orderId: { contains: cleanQuery, mode: 'insensitive' } },
        { paymentId: { contains: cleanQuery, mode: 'insensitive' } },
        { user: { name: { contains: cleanQuery, mode: 'insensitive' } } },
        { user: { email: { contains: cleanQuery, mode: 'insensitive' } } },
      ];
    }

    const where: any = { ...baseWhere };
    if (rawStatus === 'REFUNDED') {
      where.status = PaymentStatus.SUCCESS;
      where.failureReason = 'REFUNDED';
    } else if (rawStatus === 'SUCCESS') {
      where.status = PaymentStatus.SUCCESS;
      where.AND = [{ OR: [{ failureReason: null }, { failureReason: { not: 'REFUNDED' } }] }];
    } else if (rawStatus === 'PENDING' || rawStatus === 'FAILED') {
      where.status = rawStatus;
    }

    const notRefundedFilter = {
      status: PaymentStatus.SUCCESS,
      OR: [{ failureReason: null }, { failureReason: { not: 'REFUNDED' } }],
    };

    const [orders, total, paidAgg, refundedAgg, pendingCount, failedCount] = await Promise.all([
      this.prisma.walletTopupOrder.findMany({
        where,
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
              status: true,
              deletedAt: true,
            },
          },
          package: {
            select: {
              sku: true,
              name: true,
              coins: true,
              bonusCoins: true,
              totalCoins: true,
              priceInr: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.walletTopupOrder.count({ where }),
      this.prisma.walletTopupOrder.aggregate({
        where: { ...baseWhere, ...notRefundedFilter },
        _sum: { amountInr: true, coinsToCredit: true },
        _count: { _all: true },
      }),
      this.prisma.walletTopupOrder.aggregate({
        where: { ...baseWhere, status: PaymentStatus.SUCCESS, failureReason: 'REFUNDED' },
        _sum: { amountInr: true, coinsToCredit: true },
        _count: { _all: true },
      }),
      this.prisma.walletTopupOrder.count({ where: { ...baseWhere, status: PaymentStatus.PENDING } }),
      this.prisma.walletTopupOrder.count({ where: { ...baseWhere, status: PaymentStatus.FAILED } }),
    ]);

    const successOrders = paidAgg?._count?._all || 0;
    const refundedOrders = refundedAgg?._count?._all || 0;
    const grossInrCollected = Math.round(Number(paidAgg?._sum?.amountInr || 0) * 100) / 100;
    const refundedInr = Math.round(Number(refundedAgg?._sum?.amountInr || 0) * 100) / 100;
    const totalCoinsPurchased = paidAgg?._sum?.coinsToCredit || 0;

    return {
      data: orders.map((o) => ({
        id: o.id,
        orderId: o.orderId,
        paymentId: o.paymentId || null,
        provider: o.provider,
        status: o.status,
        effectiveStatus: o.status === PaymentStatus.SUCCESS && o.failureReason === 'REFUNDED' ? 'REFUNDED' : o.status,
        failureReason: o.failureReason || null,
        amountInr: Number(o.amountInr),
        coinsToCredit: o.coinsToCredit,
        package: o.package
          ? {
              sku: o.package.sku,
              name: o.package.name,
              coins: o.package.coins,
              bonusCoins: o.package.bonusCoins,
              totalCoins: o.package.totalCoins,
              priceInr: Number(o.package.priceInr),
            }
          : null,
        user: o.user
          ? {
              id: o.user.id,
              name: o.user.name,
              email: o.user.email,
              role: o.user.role,
              status: o.user.status,
              deletedAt: o.user.deletedAt,
            }
          : null,
        createdAt: o.createdAt,
        updatedAt: o.updatedAt,
      })),
      summary: {
        totalOrders: successOrders + refundedOrders + pendingCount + failedCount,
        successOrders,
        pendingOrders: pendingCount,
        failedOrders: failedCount,
        refundedOrders,
        grossInrCollected,
        refundedInr,
        totalCoinsPurchased,
      },
      total,
      page,
      limit,
      pages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  // --- Admin Complete Wallet Ledger (WalletTransaction) ---
  async getCoinTransactions(params: {
    type?: string;
    category?: string;
    userId?: string;
    query?: string;
    from?: string;
    to?: string;
    page?: number;
    limit?: number;
  } = {}) {
    const rawType = params.type || 'ALL';
    if (!WALLET_TX_TYPES.includes(rawType as any)) {
      throw new BadRequestException('type must be ALL, CREDIT or DEBIT');
    }
    const rawCategory = params.category || 'ALL';
    if (!WALLET_TX_CATEGORIES.includes(rawCategory as any)) {
      throw new BadRequestException(
        'category must be ALL, JOINING_BONUS, TOPUP_PURCHASE, STREAM_METERED_VIEW, DAKSHINA_OFFERING, ADMIN_ADJUSTMENT or PROMOTIONAL_REWARD',
      );
    }
    if (params.userId !== undefined && (typeof params.userId !== 'string' || params.userId.length > 100)) {
      throw new BadRequestException('userId must be a string of at most 100 characters');
    }
    if (params.query !== undefined && (typeof params.query !== 'string' || params.query.length > 100)) {
      throw new BadRequestException('query must be a string of at most 100 characters');
    }

    const { page, limit, skip } = normalizePageLimit(params.page, params.limit, 50, 200);
    const createdAt = buildCreatedAtRange(params.from, params.to);
    const cleanUserId = params.userId?.trim();
    const cleanQuery = params.query?.trim();

    const baseWhere: any = {};
    if (createdAt) baseWhere.createdAt = createdAt;
    if (cleanUserId) {
      baseWhere.wallet = { userId: cleanUserId };
    }
    if (cleanQuery) {
      baseWhere.OR = [
        { referenceId: { contains: cleanQuery, mode: 'insensitive' } },
        { idempotencyKey: { contains: cleanQuery, mode: 'insensitive' } },
        { wallet: { user: { name: { contains: cleanQuery, mode: 'insensitive' } } } },
        { wallet: { user: { email: { contains: cleanQuery, mode: 'insensitive' } } } },
      ];
    }

    const where: any = { ...baseWhere };
    if (rawType !== 'ALL') where.type = rawType as WalletTxType;
    if (rawCategory !== 'ALL') where.category = rawCategory as WalletTxCategory;

    const [rows, total, groups, walletAgg] = await Promise.all([
      this.prisma.walletTransaction.findMany({
        where,
        include: {
          wallet: {
            select: {
              id: true,
              balanceCoins: true,
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                  role: true,
                  status: true,
                  deletedAt: true,
                },
              },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.walletTransaction.count({ where }),
      this.prisma.walletTransaction.groupBy({
        by: ['type', 'category'],
        where: baseWhere,
        _sum: { amountCoins: true },
        _count: { _all: true },
      }),
      this.prisma.userWallet.aggregate({
        where: cleanUserId ? { userId: cleanUserId } : undefined,
        _sum: { balanceCoins: true },
      }),
    ]);

    const streamIds = Array.from(
      new Set(rows.map((r) => r.streamId).filter((id): id is string => typeof id === 'string' && id.length > 0)),
    );
    const streams = streamIds.length
      ? await this.prisma.stream.findMany({
          where: { id: { in: streamIds } },
          select: { id: true, title: true },
        })
      : [];
    const streamTitleById = new Map(streams.map((s) => [s.id, s.title]));

    let totalCreditedCoins = 0;
    let totalDebitedCoins = 0;
    let totalEntries = 0;
    const byCategory: Record<string, { type: string; count: number; coins: number }> = {};

    for (const g of groups) {
      const coins = g._sum?.amountCoins || 0;
      const count = g._count?._all || 0;
      totalEntries += count;
      if (g.type === WalletTxType.CREDIT) totalCreditedCoins += coins;
      else if (g.type === WalletTxType.DEBIT) totalDebitedCoins += coins;
      byCategory[g.category] = { type: g.type, count, coins };
    }

    return {
      data: rows.map((t) => ({
        id: t.id,
        type: t.type,
        category: t.category,
        isRefundClawback:
          t.category === WalletTxCategory.ADMIN_ADJUSTMENT &&
          typeof t.referenceId === 'string' &&
          t.referenceId.startsWith('refund_'),
        amountCoins: t.amountCoins,
        balanceBefore: t.balanceBefore,
        balanceAfter: t.balanceAfter,
        streamId: t.streamId || null,
        streamTitle: t.streamId ? streamTitleById.get(t.streamId) || null : null,
        referenceId: t.referenceId || null,
        idempotencyKey: t.idempotencyKey || null,
        metadata: t.metadata || null,
        createdAt: t.createdAt,
        user: t.wallet?.user
          ? {
              id: t.wallet.user.id,
              name: t.wallet.user.name,
              email: t.wallet.user.email,
              role: t.wallet.user.role,
              status: t.wallet.user.status,
              deletedAt: t.wallet.user.deletedAt,
              currentBalanceCoins: t.wallet.balanceCoins ?? 0,
            }
          : null,
      })),
      summary: {
        totalEntries,
        totalCreditedCoins,
        totalDebitedCoins,
        activeWalletBalanceCoins: walletAgg?._sum?.balanceCoins || 0,
        byCategory,
      },
      total,
      page,
      limit,
      pages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  // --- Pandit Profile Photo Moderation & Backfill ---
  async getAvatarRequests(status?: string) {
    const normalized = (status || 'PENDING').trim().toUpperCase();
    const validStatuses = ['ALL', 'PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'];
    if (!validStatuses.includes(normalized)) {
      throw new BadRequestException(`status must be one of: ${validStatuses.join(', ')}`);
    }

    const delegate = (this.prisma as any).avatarChangeRequest;
    if (!delegate?.findMany) {
      return { requests: [], pendingCount: 0 };
    }

    try {
      const [rows, pendingCount] = await Promise.all([
        delegate.findMany({
          where: normalized === 'ALL' ? {} : { status: normalized },
          include: {
            user: {
              select: {
                id: true,
                name: true,
                email: true,
                avatarUrl: true,
                role: true,
                status: true,
                streamerProfile: {
                  select: {
                    id: true,
                    slug: true,
                    kycStatus: true,
                    isVerifiedBadge: true,
                  },
                },
              },
            },
          },
          orderBy: { createdAt: 'desc' },
          take: 100,
        }),
        delegate.count({ where: { status: 'PENDING' } }),
      ]);

      return {
        pendingCount,
        requests: rows.map((r: any) => ({
          id: r.id,
          userId: r.userId,
          storageKey: r.storageKey,
          previewUrl:
            r.status === 'PENDING'
              ? `/api/v1/storage/pending-avatar?key=${encodeURIComponent(r.storageKey)}`
              : r.avatarUrl,
          avatarUrl: r.avatarUrl,
          status: r.status,
          rejectionReason: r.rejectionReason ?? null,
          reviewedAt: r.reviewedAt ?? null,
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
          user: r.user
            ? {
                id: r.user.id,
                name: r.user.name,
                email: r.user.email,
                avatarUrl: r.user.avatarUrl,
                role: r.user.role,
                status: r.user.status,
                streamerProfile: r.user.streamerProfile || null,
              }
            : null,
        })),
      };
    } catch (err: any) {
      if (err?.code === 'P2021' || String(err?.message || '').includes('AvatarChangeRequest')) {
        return { requests: [], pendingCount: 0 };
      }
      throw err;
    }
  }

  async reviewAvatarRequest(
    requestId: string,
    adminId: string,
    adminEmail: string,
    dto: { decision: 'APPROVED' | 'REJECTED'; rejectionReason?: string },
  ) {
    const delegate = (this.prisma as any).avatarChangeRequest;
    if (!delegate?.findUnique) {
      throw new ServiceUnavailableException('Profile photo review storage is not initialized yet.');
    }

    const reqRecord = await delegate.findUnique({
      where: { id: requestId },
      include: {
        user: {
          select: { id: true, name: true, email: true, avatarUrl: true, deletedAt: true, status: true },
        },
      },
    });
    if (!reqRecord) {
      throw new NotFoundException('Avatar change request not found');
    }
    if (reqRecord.status !== 'PENDING') {
      throw new ConflictException(`Photo request has already been ${reqRecord.status.toLowerCase()}`);
    }

    if (dto.decision === 'APPROVED') {
      if (!this.storageService) {
        throw new ServiceUnavailableException('Storage service unavailable to publish approved profile photo');
      }
      const promoted = await this.storageService.promotePrivateImageToPublicAvatar(
        reqRecord.storageKey,
        'avatar-pending',
        reqRecord.userId,
      );
      if (!promoted) {
        throw new BadRequestException('Submitted photo file is missing from staging storage');
      }

      const previousLocalKey = extractLocalAvatarStorageKey(reqRecord.user?.avatarUrl, reqRecord.userId);

      try {
        await this.prisma.$transaction(async (tx: any) => {
          const claim = await tx.avatarChangeRequest.updateMany({
            where: { id: requestId, status: 'PENDING' },
            data: {
              status: 'APPROVED',
              avatarUrl: promoted.publicUrl,
              reviewedById: adminId,
              reviewedAt: new Date(),
              rejectionReason: null,
            },
          });
          if (claim.count === 0) {
            throw new ConflictException('Avatar change request was already processed');
          }

          await tx.user.update({
            where: { id: reqRecord.userId },
            data: { avatarUrl: promoted.publicUrl },
          });

          await tx.auditLog.create({
            data: {
              actorId: adminId,
              actorEmail: adminEmail,
              action: 'ADMIN_AVATAR_CHANGE_APPROVED',
              targetResource: `AvatarChangeRequest:${requestId}`,
              details: {
                userId: reqRecord.userId,
                newAvatarUrl: promoted.publicUrl,
                previousAvatarUrl: reqRecord.user?.avatarUrl ?? null,
              },
            },
          });
        });
      } catch (err) {
        await this.storageService.deleteFile(promoted.storageKey).catch(() => {});
        throw err;
      }

      // Post-commit cleanup of private staged file and superseded local avatar
      await this.storageService.deleteFile(reqRecord.storageKey).catch(() => {});
      if (previousLocalKey && previousLocalKey !== promoted.storageKey) {
        await this.storageService.deleteFile(previousLocalKey).catch(() => {});
      }

      if (reqRecord.user?.email && !reqRecord.user?.deletedAt) {
        this.mailerService
          ?.sendAvatarReviewEmail?.(reqRecord.user.email, reqRecord.user.name, 'APPROVED')
          .catch((err) => {
            this.logger.warn(`Failed to send avatar approval email: ${err?.message || err}`);
          });
      }

      dbActivity.bumpPublicPanditsVersion();
      return {
        message: 'Pandit profile photo approved and published.',
        avatarUrl: promoted.publicUrl,
      };
    }

    // Decision === 'REJECTED'
    const cleanReason = dto.rejectionReason?.trim() || null;
    await this.prisma.$transaction(async (tx: any) => {
      const claim = await tx.avatarChangeRequest.updateMany({
        where: { id: requestId, status: 'PENDING' },
        data: {
          status: 'REJECTED',
          reviewedById: adminId,
          reviewedAt: new Date(),
          rejectionReason: cleanReason,
        },
      });
      if (claim.count === 0) {
        throw new ConflictException('Avatar change request was already processed');
      }

      await tx.auditLog.create({
        data: {
          actorId: adminId,
          actorEmail: adminEmail,
          action: 'ADMIN_AVATAR_CHANGE_REJECTED',
          targetResource: `AvatarChangeRequest:${requestId}`,
          details: {
            userId: reqRecord.userId,
            reason: cleanReason,
          },
        },
      });
    });

    if (this.storageService && reqRecord.storageKey) {
      await this.storageService.deleteFile(reqRecord.storageKey).catch(() => {});
    }

    if (reqRecord.user?.email && !reqRecord.user?.deletedAt) {
      this.mailerService
        ?.sendAvatarReviewEmail?.(reqRecord.user.email, reqRecord.user.name, 'REJECTED', cleanReason)
        .catch((err) => {
          this.logger.warn(`Failed to send avatar rejection email: ${err?.message || err}`);
        });
    }

    return { message: 'Profile photo request rejected.' };
  }

  async promotePanditKycPhoto(
    profileId: string,
    storageKey: string,
    adminId: string,
    adminEmail: string,
  ) {
    if (!this.storageService) {
      throw new ServiceUnavailableException('Storage service unavailable for KYC photo promotion');
    }

    const profile = await this.prisma.streamerProfile.findUnique({
      where: { id: profileId },
      include: {
        user: { select: { id: true, name: true, email: true, avatarUrl: true, deletedAt: true } },
      },
    });
    if (!profile || profile.user?.deletedAt) {
      throw new NotFoundException('Approved Pandit profile not found');
    }
    if (profile.kycStatus !== KycStatus.APPROVED) {
      throw new BadRequestException('Approve the Pandit KYC application before setting a profile photo');
    }

    const cleanKey = (storageKey || '').trim();
    const docs = Array.isArray(profile.kycDocuments) ? profile.kycDocuments : [];
    const belongsToProfile =
      isOwnedKycImageKey(cleanKey, profile.userId) &&
      docs.some((d: any) => d?.storageKey === cleanKey);
    if (!belongsToProfile) {
      throw new BadRequestException('Selected KYC image key does not belong to this Pandit profile');
    }

    const promoted = await this.storageService.promotePrivateImageToPublicAvatar(
      cleanKey,
      'kyc',
      profile.userId,
    );
    if (!promoted) {
      throw new BadRequestException('Selected KYC image file is no longer available on disk');
    }

    const previousLocalKey = extractLocalAvatarStorageKey(profile.user?.avatarUrl, profile.userId);
    try {
      await this.prisma.$transaction([
        this.prisma.user.update({
          where: { id: profile.userId },
          data: { avatarUrl: promoted.publicUrl },
        }),
        this.prisma.auditLog.create({
          data: {
            actorId: adminId,
            actorEmail: adminEmail,
            action: 'ADMIN_PROMOTE_KYC_PHOTO',
            targetResource: `StreamerProfile:${profileId}`,
            details: {
              userId: profile.userId,
              sourceStorageKey: cleanKey,
              newAvatarUrl: promoted.publicUrl,
              previousAvatarUrl: profile.user?.avatarUrl ?? null,
            },
          },
        }),
      ]);
    } catch (err) {
      await this.storageService.deleteFile(promoted.storageKey).catch(() => {});
      throw err;
    }

    if (previousLocalKey && previousLocalKey !== promoted.storageKey) {
      await this.storageService.deleteFile(previousLocalKey).catch(() => {});
    }

    dbActivity.bumpPublicPanditsVersion();
    return {
      message: 'Verified KYC photo set as Pandit profile picture.',
      avatarUrl: promoted.publicUrl,
    };
  }

  async syncApprovedPanditAvatars(adminId: string, adminEmail: string) {
    if (!this.storageService) {
      throw new ServiceUnavailableException('Storage service unavailable for KYC photo sync');
    }
    return this.syncApprovedPanditAvatarsInternal({
      actorId: adminId,
      actorEmail: adminEmail,
      action: 'ADMIN_SYNC_KYC_AVATARS',
    });
  }

  private async syncApprovedPanditAvatarsInternal(auditActor?: {
    actorId: string;
    actorEmail: string;
    action: string;
  }) {
    if (!this.storageService) {
      return { scanned: 0, updated: 0, skipped: 0, updatedUsers: [] as Array<{ userId: string; name: string; avatarUrl: string }> };
    }

    const approvedProfiles = await this.prisma.streamerProfile.findMany({
      where: {
        kycStatus: KycStatus.APPROVED,
        user: { deletedAt: null },
      },
      include: {
        user: { select: { id: true, name: true, email: true, avatarUrl: true } },
      },
    });

    let updated = 0;
    let skipped = 0;
    const updatedUsers: Array<{ userId: string; name: string; avatarUrl: string }> = [];

    for (const profile of approvedProfiles) {
      if (!shouldPopulateAvatarFromKyc(profile.user?.avatarUrl)) {
        skipped++;
        continue;
      }

      const kycPhotoKey = resolveKycPhotographKey(profile.kycDocuments, profile.userId);
      if (!kycPhotoKey) {
        skipped++;
        continue;
      }

      let promoted: { storageKey: string; publicUrl: string } | null = null;
      try {
        promoted = await this.storageService.promotePrivateImageToPublicAvatar(
          kycPhotoKey,
          'kyc',
          profile.userId,
        );
      } catch (err: any) {
        this.logger.warn(
          `syncApprovedPanditAvatars skipped [${profile.userId}]: ${err?.message || err}`,
        );
        skipped++;
        continue;
      }

      if (!promoted) {
        this.logger.warn(
          `KYC photograph [${kycPhotoKey}] not found on disk during avatar sync for [${profile.user?.email || profile.userId}]`,
        );
        skipped++;
        continue;
      }

      try {
        let didUpdate = false;
        if (typeof (this.prisma.user as any)?.updateMany === 'function') {
          const cas = await this.prisma.user.updateMany({
            where: {
              id: profile.userId,
              avatarUrl: profile.user?.avatarUrl ?? null,
            },
            data: { avatarUrl: promoted.publicUrl },
          });
          didUpdate = (cas?.count ?? 0) > 0;
        } else {
          await this.prisma.user.update({
            where: { id: profile.userId },
            data: { avatarUrl: promoted.publicUrl },
          });
          didUpdate = true;
        }

        if (!didUpdate) {
          await this.storageService.deleteFile(promoted.storageKey).catch(() => {});
          skipped++;
          continue;
        }

        updated++;
        updatedUsers.push({
          userId: profile.userId,
          name: profile.user?.name || 'Pandit',
          avatarUrl: promoted.publicUrl,
        });
      } catch (err: any) {
        await this.storageService.deleteFile(promoted.storageKey).catch(() => {});
        this.logger.warn(
          `Failed updating avatarUrl during KYC backfill for [${profile.userId}]: ${err?.message || err}`,
        );
        skipped++;
      }
    }

    if (auditActor || updated > 0) {
      await this.prisma.auditLog
        .create({
          data: {
            actorId: auditActor?.actorId || 'system-startup',
            actorEmail: auditActor?.actorEmail || 'system@paramdarshan.com',
            action: auditActor?.action || 'SYSTEM_AUTO_SYNC_KYC_AVATARS',
            targetResource: 'StreamerProfile:BatchSync',
            details: {
              scanned: approvedProfiles.length,
              updated,
              skipped,
            },
          },
        })
        .catch(() => {});
    }

    if (updated > 0) {
      dbActivity.bumpPublicPanditsVersion();
    }

    return {
      scanned: approvedProfiles.length,
      updated,
      skipped,
      updatedUsers,
    };
  }
}
