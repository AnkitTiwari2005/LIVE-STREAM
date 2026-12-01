import { Controller, Get, Logger, ServiceUnavailableException } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../../common/decorators/public.decorator';
import { PrismaService } from '../../database/prisma.service';
import { findPendingMigrations } from '../../common/migration-check';

@SkipThrottle()
@Controller('health')
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Get('live')
  getLive() {
    return { status: 'ok', uptime: process.uptime(), timestamp: new Date().toISOString() };
  }

  @Public()
  @Get('ready')
  async getReady() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch (e: any) {
      // B-28: Return HTTP 503 Service Unavailable when database is unreachable
      // Log the real reason server-side; the endpoint is public (cron monitors, load balancers) so never echo
      // Prisma's message - it can contain the database host/port.
      this.logger.error(`Readiness check failed: ${e?.message || e}`);
      throw new ServiceUnavailableException({ status: 'unready', error: 'database unreachable' });
    }
    const pending = await findPendingMigrations(this.prisma);
    if (pending && pending.length > 0) {
      this.logger.warn(`Database migrations pending (${pending.join(', ')}). Run \`npx prisma migrate deploy\`.`);
      if (process.env.STRICT_MIGRATION_READINESS === 'true') {
        throw new ServiceUnavailableException({
          status: 'unready',
          error: 'Database migrations pending - run `npx prisma migrate deploy` before serving traffic',
        });
      }
    }
    return { status: 'ready', database: 'connected' };
  }
}
