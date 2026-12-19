import { Controller, Get, HttpCode, Inject } from '@nestjs/common';
import { sql as rawSql } from 'drizzle-orm';
import Redis from 'ioredis';
import { Public } from '../authz/public.decorator';
import { APP_CONFIG, DB } from '../common/tokens';
import type { Database } from '@raqeem/db';
import type { Env } from '@raqeem/shared';

@Public()
@Controller('health')
export class HealthController {
  private readonly redis: Redis;

  constructor(
    @Inject(DB) private readonly database: Database,
    @Inject(APP_CONFIG) private readonly config: Env,
  ) {
    this.redis = new Redis(this.config.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1 });
  }

  @Get('live')
  @HttpCode(200)
  live(): { status: string } {
    return { status: 'ok' };
  }

  /** Readiness means the process can serve traffic: database and queue reachable. */
  @Get('ready')
  async ready(): Promise<{ status: string; checks: Record<string, string> }> {
    const checks: Record<string, string> = {};
    try {
      await this.database.execute(rawSql`select 1`);
      checks.database = 'ok';
    } catch (error) {
      checks.database = error instanceof Error ? error.message : 'error';
    }
    try {
      if (this.redis.status === 'wait') await this.redis.connect();
      await this.redis.ping();
      checks.redis = 'ok';
    } catch (error) {
      checks.redis = error instanceof Error ? error.message : 'error';
    }
    const status = Object.values(checks).every((value) => value === 'ok') ? 'ok' : 'degraded';
    return { status, checks };
  }
}
