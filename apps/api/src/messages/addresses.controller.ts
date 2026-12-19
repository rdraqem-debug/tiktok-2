import { Controller, Get, Inject, Param, Query } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Database } from '@raqeem/db';
import { RequirePermission } from '../authz/permissions.decorator';
import { DB } from '../common/tokens';

/**
 * The addresses the system can reach on a channel. Empty today for email and
 * sms, and the screens say so in words rather than showing a zero.
 */
@Controller('accounts/:adAccountId/addresses')
export class AddressesController {
  constructor(@Inject(DB) private readonly database: Database) {}

  @Get()
  @RequirePermission({ action: 'message.send', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async list(@Param('adAccountId') adAccountId: string, @Query('channel') channel: string) {
    const wanted = channel === 'sms' ? 'sms' : 'email';
    const rows = (await this.database.execute(sql`
      select contact_key, channel, address from contact_addresses
       where ad_account_id = ${adAccountId} and channel = ${wanted}
       order by contact_key
       limit 5000
    `)) as unknown as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      contactKey: String(row.contact_key),
      channel: String(row.channel),
      address: String(row.address),
    }));
  }
}
