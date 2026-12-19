import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { createDb, type Database, type DbHandle } from '@raqeem/db';
import type { Env } from '@raqeem/shared';
import { APP_CONFIG } from './common/tokens';

@Injectable()
export class DatabaseService implements OnApplicationShutdown {
  readonly db: Database;
  private readonly handle: DbHandle;

  constructor(@Inject(APP_CONFIG) config: Env) {
    this.handle = createDb(config.DATABASE_URL);
    this.db = this.handle.db;
  }

  async onApplicationShutdown(): Promise<void> {
    await this.handle.close();
  }
}
