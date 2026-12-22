/**
 * PresenceService — live viewer count + viewer list for Param Darshan streams.
 *
 * Sources of truth (in order):
 *   1. Redis Set  `stream:viewers:{streamId}`  — identities of live viewers
 *   2. In-memory Map<streamId, Set<identity>>  — fallback when Redis is down
 *
 * Broadcast:
 *   - `stream:viewer_count` { streamId, count } throttled to 1/s per stream
 *   - Published to Redis channel `shubh:presence:count` so the worker process
 *     (which runs the reconciler cron but has no Socket.IO server) can notify
 *     the api process which does the actual socket.io broadcast.
 *
 * Not persisted to DB — counts are ephemeral live-only data.
 */

import { Injectable, Inject, Logger, OnModuleDestroy } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import {
  IVideoProviderService,
  VIDEO_PROVIDER_TOKEN,
} from '../video/interfaces/video-provider.interface';
import Redis from 'ioredis';
import { createOptionalRedisClient } from '../../common/redis/redis.util';
import { dbActivity } from '../../common/db-activity.coordinator';
import { isMaintenanceModeEnabled } from '../../common/config/maintenance.config';

export interface ViewerEntry {
  identity: string;
  displayName: string;
  isGuest: boolean;
  joinedAtMs: number;
}

interface InternalViewerRecord extends ViewerEntry {
  socketIds: Set<string>;
  /** true while LiveKit reports this identity in the room (webhook / reconciler) */
  inLivekit: boolean;
}

@Injectable()
export class PresenceService implements OnModuleDestroy {
  private readonly logger = new Logger(PresenceService.name);
  private static readonly IDLE_RECONCILE_INTERVAL_MS = 3 * 60 * 60_000;

  /** Publisher / regular redis connection */
  private redis: Redis | null = null;
  private lastReconcileAt = 0;

  /** Dedicated subscriber connection (a subscribed redis client cannot issue commands) */
  private redisSubscriber: Redis | null = null;

  /** In-memory fallback sets: streamId -> Set<identity> */
  private readonly memoryViewers = new Map<string, Set<string>>();

  /** In-memory rich viewer registry: streamId -> Map<identity, InternalViewerRecord> */
  private readonly streamViewers = new Map<string, Map<string, InternalViewerRecord>>();

  /** Per-stream throttle timer handles */
  private readonly throttleTimers = new Map<string, NodeJS.Timeout>();

  /**
   * ChatGateway reference — set via setGateway() after gateway.afterInit()
   * to avoid a circular NestJS DI cycle (PresenceService→ChatGateway→ChatModule→PresenceService).
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private gateway: any = null;
  private reconcileTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(VIDEO_PROVIDER_TOKEN)
    private readonly videoProvider: IVideoProviderService,
  ) {
    this.redis = createOptionalRedisClient(this.logger, 'PresenceService');
  }

  /**
   * Called by ChatGateway.afterInit() to wire in the gateway reference
   * and start the cross-process subscriber (api process only).
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  setGateway(gw: any) {
    this.gateway = gw;
    // Run every 30s when broadcasts, viewers, or sockets are active; back off to 3h when idle
    // so serverless Postgres can suspend cleanly during inactivity.
    if (!this.reconcileTimer) {
      this.reconcileTimer = setInterval(() => {
        if (isMaintenanceModeEnabled()) {
          return;
        }
        const hasActivity =
          this.streamViewers.size > 0 ||
          (this.gateway?.server?.engine?.clientsCount ?? 0) > 0 ||
          dbActivity.isBroadcastActive();
        if (!hasActivity && Date.now() - this.lastReconcileAt < PresenceService.IDLE_RECONCILE_INTERVAL_MS) {
          return;
        }
        this.lastReconcileAt = Date.now();
        this.reconcileAll().catch(() => {});
      }, 30_000);
      this.reconcileTimer.unref?.();
    }
    if (!this.redisSubscriber && this.redis) {
      const sub = createOptionalRedisClient(this.logger, 'PresenceService (sub)');
      if (sub) {
        this.redisSubscriber = sub;
        const subscribe = () => sub.subscribe('shubh:presence:count').catch(() => {});
        sub.on('ready', subscribe);
        if (sub.status === 'ready') subscribe();
        sub.on('message', (_channel, msg) => {
          try {
            const payload = JSON.parse(msg);
            if (payload?.streamId && typeof payload.count === 'number') {
              // Emit only to this API node's local sockets so RedisIoAdapter does not re-fanout N+1 times
              this.emitCount(payload.streamId, payload.count, true);
            }
          } catch {
            // malformed message — ignore
          }
        });
      }
    }
  }

  onModuleDestroy() {
    if (this.reconcileTimer) {
      clearInterval(this.reconcileTimer);
      this.reconcileTimer = null;
    }
    if (this.redis) this.redis.disconnect();
    if (this.redisSubscriber) this.redisSubscriber.disconnect();
  }

  private isRedisReady(): boolean {
    return !!(this.redis && this.redis.status === 'ready');
  }

  // ---------------------------------------------------------------------------
  // Viewer tracking
  // ---------------------------------------------------------------------------

  /**
   * Register a viewer session from Socket.IO or LiveKit webhook.
   * Tracks multiple sockets per identity so multi-tab or reconnect does not inflate count.
   */
  async addViewerSession(
    streamId: string,
    identity: string,
    displayName: string = 'Devotee',
    isGuest: boolean = false,
    socketId?: string,
    source: 'socket' | 'livekit' = 'socket',
  ): Promise<{ isNewViewer: boolean; count: number }> {
    let streamMap = this.streamViewers.get(streamId);
    if (!streamMap) {
      streamMap = new Map();
      this.streamViewers.set(streamId, streamMap);
    }

    let isNewViewer = false;
    let record = streamMap.get(identity);

    if (record) {
      if (socketId) record.socketIds.add(socketId);
      if (source === 'livekit') record.inLivekit = true;
      if (displayName && displayName !== 'Devotee') {
        record.displayName = displayName;
      }
    } else {
      isNewViewer = true;
      record = {
        identity,
        displayName: displayName || 'Devotee',
        isGuest,
        joinedAtMs: Date.now(),
        socketIds: new Set(socketId ? [socketId] : []),
        inLivekit: source === 'livekit',
      };
      streamMap.set(identity, record);
    }

    // Keep memoryViewers Set in sync
    const mem = this.memoryViewers.get(streamId) ?? new Set();
    mem.add(identity);
    this.memoryViewers.set(streamId, mem);

    // Redis sync (Set for identities + Hash for rich metadata)
    try {
      if (this.isRedisReady() && this.redis) {
        await this.redis.sadd(`stream:viewers:${streamId}`, identity);
        await this.redis.hset(
          `stream:viewer_meta:${streamId}`,
          identity,
          JSON.stringify({
            identity,
            displayName: record.displayName,
            isGuest: record.isGuest,
            joinedAtMs: record.joinedAtMs,
          }),
        );
        await this.redis.expire(`stream:viewers:${streamId}`, 3600);
        await this.redis.expire(`stream:viewer_meta:${streamId}`, 3600);
      }
    } catch {}

    const count = await this.getCount(streamId);
    return { isNewViewer, count };
  }

  /** Backward-compatible helper (calls addViewerSession) */
  async addViewer(streamId: string, identity: string) {
    // Called by the LiveKit webhook (participant_joined)
    const isGuest = identity.startsWith('priv_guest_');
    await this.addViewerSession(streamId, identity, 'Devotee', isGuest, undefined, 'livekit');
  }

  /**
   * Remove a viewer socket or identity.
   * If socketId is provided, identity is only evicted when all sockets for that identity disconnect.
   */
  async removeViewerSocket(
    streamId: string,
    identity: string,
    socketId?: string,
  ): Promise<{ isViewerRemoved: boolean; count: number }> {
    const streamMap = this.streamViewers.get(streamId);
    let isViewerRemoved = false;

    if (streamMap) {
      const record = streamMap.get(identity);
      if (record) {
        if (socketId) {
          record.socketIds.delete(socketId);
        } else {
          // webhook participant_left / reconciler: LiveKit no longer has this identity
          record.inLivekit = false;
        }
        // A viewer is present while they hold a chat socket OR a LiveKit participant: dropping the
        // chat socket must not hide someone who is still watching the video (mobile networks flap).
        if (record.socketIds.size === 0 && !record.inLivekit) {
          streamMap.delete(identity);
          isViewerRemoved = true;
          if (streamMap.size === 0) {
            this.streamViewers.delete(streamId);
          }
        }
      }
    } else {
      // Fallback if record was only in memoryViewers
      const mem = this.memoryViewers.get(streamId);
      if (mem && mem.has(identity)) {
        mem.delete(identity);
        isViewerRemoved = true;
      }
    }

    if (isViewerRemoved) {
      const mem = this.memoryViewers.get(streamId);
      if (mem) {
        mem.delete(identity);
        if (mem.size === 0) this.memoryViewers.delete(streamId);
      }

      try {
        if (this.isRedisReady() && this.redis) {
          await this.redis.srem(`stream:viewers:${streamId}`, identity);
          await this.redis.hdel(`stream:viewer_meta:${streamId}`, identity);
        }
      } catch {}
    }

    const count = await this.getCount(streamId);
    return { isViewerRemoved, count };
  }

  /** LiveKit webhook participant_left */
  async removeViewer(streamId: string, identity: string) {
    await this.removeViewerSocket(streamId, identity);
  }

  async getCount(streamId: string): Promise<number> {
    const memCount =
      this.streamViewers.get(streamId)?.size ??
      this.memoryViewers.get(streamId)?.size ??
      0;
    try {
      if (this.isRedisReady() && this.redis) {
        const redisCount = await this.redis.scard(`stream:viewers:${streamId}`);
        return Math.max(redisCount, memCount);
      }
    } catch {}
    return memCount;
  }

  async clearStream(streamId: string) {
    try {
      if (this.isRedisReady() && this.redis) {
        await this.redis.del(`stream:viewers:${streamId}`);
        await this.redis.del(`stream:viewer_meta:${streamId}`);
      }
    } catch {}
    this.memoryViewers.delete(streamId);
    this.streamViewers.delete(streamId);
  }

  // ---------------------------------------------------------------------------
  // Broadcast helpers
  // ---------------------------------------------------------------------------

  /**
   * Throttled broadcast — at most 1 `stream:viewer_count` event per second per stream.
   * When running in headless worker (no Socket.IO server), publishes to Redis channel
   * so API instances relay to their connected clients; when running in API, emits directly
   * (synced cluster-wide via RedisIoAdapter).
   */
  broadcastCount(streamId: string, count?: number) {
    if (this.throttleTimers.has(streamId)) return;
    const timer = setTimeout(async () => {
      this.throttleTimers.delete(streamId);
      const finalCount = count !== undefined ? count : await this.getCount(streamId);
      if (this.gateway?.server) {
        this.emitCount(streamId, finalCount, false);
        return;
      }
      const payload = JSON.stringify({ streamId, count: finalCount });
      try {
        if (this.isRedisReady() && this.redis) {
          await this.redis.publish('shubh:presence:count', payload);
        }
      } catch {}
    }, 1000);
    this.throttleTimers.set(streamId, timer);
  }

  /** Immediately emit count over Socket.IO (called in api process only) */
  private emitCount(streamId: string, count: number, localOnly = false) {
    if (this.gateway?.server) {
      const emitter = localOnly && this.gateway.server.local ? this.gateway.server.local : this.gateway.server;
      emitter
        .to(`stream:${streamId}`)
        .emit('stream:viewer_count', { streamId, count });
    }
  }

  /**
   * Send current viewer count to a single socket immediately (on chat:join).
   */
  async sendCountToSocket(streamId: string, socketId: string) {
    const count = await this.getCount(streamId);
    if (this.gateway?.server) {
      this.gateway.server
        .to(socketId)
        .emit('stream:viewer_count', { streamId, count });
    }
  }

  // ---------------------------------------------------------------------------
  // Viewer list (for studio panel)
  // ---------------------------------------------------------------------------

  async getViewerList(streamId: string, streamerId: string): Promise<ViewerEntry[]> {
    const viewersMap = new Map<string, ViewerEntry>();

    // 1. Gather all viewers from local in-memory registry
    const streamMap = this.streamViewers.get(streamId);
    if (streamMap) {
      for (const [id, record] of streamMap.entries()) {
        if (id !== streamerId) {
          viewersMap.set(id, {
            identity: record.identity,
            displayName: record.displayName,
            isGuest: record.isGuest,
            joinedAtMs: record.joinedAtMs,
          });
        }
      }
    }

    // 2. Supplement from Redis hash if available
    try {
      if (this.isRedisReady() && this.redis) {
        const metas = await this.redis.hgetall(`stream:viewer_meta:${streamId}`);
        if (metas) {
          for (const [id, jsonStr] of Object.entries(metas)) {
            if (id !== streamerId && !viewersMap.has(id)) {
              try {
                const parsed = JSON.parse(jsonStr);
                viewersMap.set(id, parsed);
              } catch {}
            }
          }
        }
      }
    } catch {}

    // 3. Supplement with LiveKit room participants (best-effort)
    try {
      const participants = (await this.videoProvider.listParticipants(streamId)) ?? [];
      for (const p of participants) {
        if (!p.hidden && p.identity !== streamerId) {
          const existing = viewersMap.get(p.identity);
          if (existing) {
            if (p.name && (!existing.displayName || existing.displayName === 'Devotee')) {
              existing.displayName = p.name;
            }
            if (p.joinedAtMs) {
              existing.joinedAtMs = Math.min(existing.joinedAtMs, p.joinedAtMs);
            }
          } else {
            viewersMap.set(p.identity, {
              identity: p.identity,
              displayName: p.name || 'Devotee',
              isGuest: p.identity.startsWith('priv_guest_'),
              joinedAtMs: p.joinedAtMs || Date.now(),
            });
          }
        }
      }
    } catch (err: any) {
      this.logger.debug(`getViewerList LiveKit fallback: ${err.message}`);
    }

    // 4. Resolve missing names from DB
    const list = Array.from(viewersMap.values());
    const unresolvedUserIds = list
      .filter((v) => !v.isGuest && (!v.displayName || v.displayName === 'Devotee'))
      .map((v) => v.identity);

    if (unresolvedUserIds.length > 0) {
      try {
        const dbUsers = await this.prisma.user.findMany({
          where: { id: { in: unresolvedUserIds } },
          select: { id: true, name: true },
        });
        const nameMap = new Map(dbUsers.map((u) => [u.id, u.name]));
        for (const v of list) {
          const resolvedName = nameMap.get(v.identity);
          if (resolvedName) v.displayName = resolvedName;
        }
      } catch {}
    }

    const unresolvedGuestSessionIds = list
      .filter((v) => v.isGuest && (!v.displayName || v.displayName === 'Devotee'))
      .map((v) => v.identity.replace('priv_guest_', ''));

    if (unresolvedGuestSessionIds.length > 0) {
      try {
        const guestSessions = await this.prisma.viewerSession.findMany({
          where: { id: { in: unresolvedGuestSessionIds } },
          select: { id: true, guestName: true },
        });
        const guestNameMap = new Map(guestSessions.map((s) => [s.id, s.guestName ?? 'Devotee']));
        for (const v of list) {
          const sId = v.identity.replace('priv_guest_', '');
          const gName = guestNameMap.get(sId);
          if (gName) v.displayName = gName;
        }
      } catch {}
    }

    return list.sort((a, b) => a.joinedAtMs - b.joinedAtMs);
  }

  // ---------------------------------------------------------------------------
  // Reconciler (called by CronTasksService every 30s)
  // ---------------------------------------------------------------------------

  /**
   * Syncs Redis viewer sets against LiveKit ground truth for all active streams
   * while keeping actively connected chat viewers intact.
   * Safe to call from the worker process (emits via Redis pub/sub, not socket.io direct).
   */
  async reconcileAll() {
    if (isMaintenanceModeEnabled()) return;
    try {
      const activeStreams = await this.prisma.stream.findMany({
        where: { status: { in: ['LIVE', 'RECONNECTING_GRACE_PERIOD'] } },
        select: { id: true, streamerId: true, peakViewers: true },
      });

      for (const stream of activeStreams) {
        try {
          const participants = await this.videoProvider.listParticipants(stream.id);
          if (participants === null) continue; // LiveKit unreachable: change nothing, never read it as "room empty"
          const livekitViewers = participants.filter(
            (p) => !p.hidden && p.identity !== stream.streamerId,
          );
          const lkIds = new Set(livekitViewers.map((p) => p.identity));

          // 1. LiveKit is the ground truth for the video side: forget identities it no longer has
          //    (a missed participant_left webhook would otherwise leave a ghost forever). A viewer
          //    that still has a chat socket stays; one that has neither is removed.
          const known = this.streamViewers.get(stream.id);
          if (known) {
            for (const [identity, rec] of [...known.entries()]) {
              if (rec.inLivekit && !lkIds.has(identity)) {
                await this.removeViewerSocket(stream.id, identity);
              }
            }
          }

          // 2. Add anyone LiveKit has that we do not know about yet
          for (const p of livekitViewers) {
            await this.addViewerSession(
              stream.id,
              p.identity,
              p.name || 'Devotee',
              p.identity.startsWith('priv_guest_'),
              undefined,
              'livekit',
            );
          }

          const count = await this.getCount(stream.id);

          // Update peakViewers if count grew
          if (count > stream.peakViewers) {
            await this.prisma.stream.update({
              where: { id: stream.id },
              data: { peakViewers: count },
            });
          }

          // Broadcast updated count
          this.broadcastCount(stream.id, count);
        } catch (err: any) {
          this.logger.debug(`reconcileAll: stream ${stream.id}: ${err.message}`);
        }
      }
    } catch (err: any) {
      this.logger.warn(`reconcileAll outer error: ${err.message}`);
    }
  }
}
