import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Database } from '@raqeem/db';
import { DB } from '../common/tokens';

type Row = Record<string, unknown>;
function rows(result: unknown): Row[] {
  return (result as Row[]) ?? [];
}

export interface ActiveAccountView {
  id: string;
  name: string;
  /** Where the id came from, so a screen can say it out loud. */
  source: 'connection' | 'fallback' | 'none';
  platform: string | null;
  connectionStatus: string | null;
  message: string;
}

/**
 * One place decides which ad account the screens read.
 *
 * The account of a live platform connection wins (a mock connection counts, so
 * the flow can be tested end to end without a real key); with no connection the
 * oldest account is the fallback, and the answer says so in words. Nothing in
 * the web app carries an account id of its own.
 */
@Injectable()
export class ActiveAccountService {
  constructor(@Inject(DB) private readonly database: Database) {}

  async active(): Promise<ActiveAccountView> {
    const connected = rows(
      await this.database.execute(sql`
        select c.ad_account_id as id, a.name, c.platform, c.status
          from platform_connections c
          join ad_accounts a on a.id = c.ad_account_id
         where c.status = 'connected'
         order by case when c.platform = 'mock' then 1 else 0 end asc, c.updated_at desc
         limit 1
      `),
    )[0];
    if (connected) {
      const platform = String(connected.platform);
      return {
        id: String(connected.id),
        name: String(connected.name),
        source: 'connection',
        platform,
        connectionStatus: String(connected.status),
        message: `الصفحات بتقرأ الحساب اللي عليه اتصال «${platform}» شغّال.`,
      };
    }
    const fallback = rows(
      await this.database.execute(sql`select id, name from ad_accounts order by created_at asc limit 1`),
    )[0];
    if (!fallback) {
      return {
        id: '',
        name: '',
        source: 'none',
        platform: null,
        connectionStatus: null,
        message: 'مفيش أي حساب في النظام.',
      };
    }
    return {
      id: String(fallback.id),
      name: String(fallback.name),
      source: 'fallback',
      platform: null,
      connectionStatus: null,
      message: 'مفيش اتصال منصة شغّال، فالصفحات بتقرأ الحساب الافتراضي لحد ما يتم الربط.',
    };
  }
}
