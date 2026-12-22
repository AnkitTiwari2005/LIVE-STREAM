import { INestApplicationContext, Logger } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import Redis from 'ioredis';
import { resolveRedisUrl } from './redis.util';
import { isMaintenanceModeEnabled } from '../config/maintenance.config';

/**
 * Attaches `@socket.io/redis-adapter` when `REDIS_URL` is configured and reachable,
 * allowing multi-node Socket.IO chat/telemetry rooms to sync seamlessly.
 * When `REDIS_URL` is unset (single-host deploys) or unreachable, cleanly falls back
 * to Socket.IO's default single-node in-memory adapter.
 */
export class RedisIoAdapter extends IoAdapter {
  private readonly logger = new Logger(RedisIoAdapter.name);
  private adapterConstructor: ReturnType<typeof createAdapter> | null = null;
  private pubClient: Redis | null = null;
  private subClient: Redis | null = null;

  constructor(app: INestApplicationContext) {
    super(app);
  }

  async connectToRedis(): Promise<boolean> {
    const redisUrl = resolveRedisUrl();
    if (!redisUrl) {
      this.logger.log('Socket.IO Redis adapter: REDIS_URL not set — using single-node in-memory adapter.');
      return false;
    }

    let pub: Redis | null = null;
    let sub: Redis | null = null;
    try {
      pub = new Redis(redisUrl, {
        lazyConnect: true,
        enableOfflineQueue: false,
        maxRetriesPerRequest: 1,
        // Never give up: a short Redis outage must not leave chat / viewer counts un-synced between nodes until
        // the next restart. (Startup is still bounded by the 5 s connect timeout below, which disconnects.)
        retryStrategy: (times: number) => Math.min(times * 500, 5000),
      });
      sub = pub.duplicate();

      pub.on('error', (err) => this.logger.warn(`RedisIoAdapter pub error: ${err?.message || err}`));
      sub.on('error', (err) => this.logger.warn(`RedisIoAdapter sub error: ${err?.message || err}`));

      await Promise.race([
        Promise.all([pub.connect(), sub.connect()]),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Redis connect timeout (5s)')), 5000)),
      ]);

      this.pubClient = pub;
      this.subClient = sub;
      this.adapterConstructor = createAdapter(pub, sub);
      this.logger.log('Socket.IO Redis adapter connected and enabled for multi-node cluster sync.');
      return true;
    } catch (err: any) {
      this.logger.warn(
        `Socket.IO Redis adapter unavailable (${err?.message || err}) — using in-memory fallback.`,
      );
      try {
        pub?.disconnect();
      } catch {}
      try {
        sub?.disconnect();
      } catch {}
      return false;
    }
  }

  createIOServer(port: number, options?: any): any {
    const prevAllowRequest = options?.allowRequest;
    const server = super.createIOServer(port, {
      ...options,
      allowRequest: (req: any, callback: (err: string | null | undefined, success: boolean) => void) => {
        if (isMaintenanceModeEnabled()) {
          return callback('MAINTENANCE_MODE', false);
        }
        if (typeof prevAllowRequest === 'function') {
          return prevAllowRequest(req, callback);
        }
        return callback(null, true);
      },
    });
    if (this.adapterConstructor) {
      server.adapter(this.adapterConstructor);
    }
    return server;
  }

  async close(server: any): Promise<any> {
    try {
      this.pubClient?.disconnect();
    } catch {}
    try {
      this.subClient?.disconnect();
    } catch {}
    this.pubClient = null;
    this.subClient = null;
    this.adapterConstructor = null;
    return super.close(server);
  }
}
