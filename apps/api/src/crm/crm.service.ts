import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { createDb, type DbHandle } from '@raqeem/db';
import type { Env, Logger } from '@raqeem/shared';
import { APP_CONFIG, LOGGER } from '../common/tokens';

/**
 * Read-only window into the travel CRM's own database.
 *
 * The portal never writes there and never copies rows across: this reads what
 * the CRM already holds through a SELECT-only role. The permission check for
 * the phone numbers lives in the controller, not here, so the same rows can be
 * served masked or whole depending on who asked.
 */
export interface CrmContact {
  id: string;
  name: string;
  phone: string;
  stage: string;
  source: string;
  serviceType: string | null;
  createdAt: string;
}

export interface CrmSummary {
  configured: boolean;
  error: string | null;
  total: number;
  last7: number;
  stages: { stage: string; count: number }[];
  newest: CrmContact[];
  readAt: string;
  phonesMasked: boolean;
}

@Injectable()
export class CrmService implements OnApplicationShutdown {
  private handle: DbHandle | null = null;

  constructor(
    @Inject(APP_CONFIG) private readonly config: Env,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  private client(): DbHandle | null {
    const url = this.config.CRM_DATABASE_URL;
    if (!url) return null;
    if (!this.handle) this.handle = createDb(url, { max: 2 });
    return this.handle;
  }

  async read(): Promise<CrmSummary> {
    const readAt = new Date().toISOString();
    const empty: CrmSummary = {
      configured: false,
      error: null,
      total: 0,
      last7: 0,
      stages: [],
      newest: [],
      readAt,
      phonesMasked: true,
    };
    const client = this.client();
    if (!client) {
      return { ...empty, error: 'CRM_DATABASE_URL غير مضبوط على هذه النسخة' };
    }
    try {
      const totals = await client.sql<{ total: number }[]>`
        select count(*)::int as total from "Customer"
      `;
      const recent = await client.sql<{ count: number }[]>`
        select count(*)::int as count
        from "Customer"
        where "createdAt" >= now() - interval '7 days'
      `;
      const stages = await client.sql<{ stage: string; count: number }[]>`
        select stage, count(*)::int as count
        from "Customer"
        group by stage
        order by count desc
      `;
      const newest = await client.sql<
        { id: string; name: string; phone: string; stage: string; source: string; serviceType: string | null; createdAt: Date }[]
      >`
        select id, name, phone, stage, source, "serviceType", "createdAt"
        from "Customer"
        order by "createdAt" desc, id
        limit 8
      `;
      return {
        configured: true,
        error: null,
        total: totals[0]?.total ?? 0,
        last7: recent[0]?.count ?? 0,
        stages: stages.map((row) => ({ stage: row.stage, count: row.count })),
        newest: newest.map((row) => ({
          id: row.id,
          name: row.name,
          phone: row.phone,
          stage: row.stage,
          source: row.source,
          serviceType: row.serviceType,
          createdAt: new Date(row.createdAt).toISOString(),
        })),
        readAt,
        phonesMasked: true,
      };
    } catch (error) {
      this.logger.error({ err: error }, 'crm read failed');
      return { ...empty, error: error instanceof Error ? error.message : 'تعذّرت قراءة قاعدة الـCRM' };
    }
  }

  /**
   * Look up customers by their WhatsApp handle (the wa_id, digits only).
   *
   * The inbox matches a conversation to its CRM contact through this, so the
   * contact is never copied: the phone is normalised on both sides and the row
   * comes back from the CRM itself. A CRM that is down returns an empty map,
   * which the inbox shows as "contact not read", never as "no contact".
   */
  async byHandles(handles: string[]): Promise<Map<string, CrmContact>> {
    const unique = [...new Set(handles.map((handle) => String(handle).replace(/[^0-9]/g, '')).filter(Boolean))];
    const found = new Map<string, CrmContact>();
    if (unique.length === 0) return found;
    const client = this.client();
    if (!client) return found;
    try {
      const rows = await client.sql<
        { id: string; name: string; phone: string; stage: string; source: string; serviceType: string | null; createdAt: Date }[]
      >`
        select id, name, phone, stage, source, "serviceType", "createdAt"
          from "Customer"
         where regexp_replace(phone, '[^0-9]', '', 'g') = any(${unique})
         order by "createdAt" desc
      `;
      for (const row of rows) {
        const handle = String(row.phone).replace(/[^0-9]/g, '');
        if (!found.has(handle)) {
          found.set(handle, {
            id: row.id,
            name: row.name,
            phone: row.phone,
            stage: row.stage,
            source: row.source,
            serviceType: row.serviceType,
            createdAt: new Date(row.createdAt).toISOString(),
          });
        }
      }
      return found;
    } catch (error) {
      this.logger.error({ err: error }, 'crm contact lookup failed');
      return found;
    }
  }

  /** Search customers by name or phone, for the inbox's search box. */
  async searchContacts(term: string, limit = 20): Promise<CrmContact[]> {
    const query = term.trim();
    if (query.length < 2) return [];
    const client = this.client();
    if (!client) return [];
    try {
      const rows = await client.sql<
        { id: string; name: string; phone: string; stage: string; source: string; serviceType: string | null; createdAt: Date }[]
      >`
        select id, name, phone, stage, source, "serviceType", "createdAt"
          from "Customer"
         where name ilike ${'%' + query + '%'} or phone ilike ${'%' + query + '%'}
         order by "createdAt" desc
         limit ${Math.min(Math.max(limit, 1), 50)}
      `;
      return rows.map((row) => ({
        id: row.id,
        name: row.name,
        phone: row.phone,
        stage: row.stage,
        source: row.source,
        serviceType: row.serviceType,
        createdAt: new Date(row.createdAt).toISOString(),
      }));
    } catch (error) {
      this.logger.error({ err: error }, 'crm contact search failed');
      return [];
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await this.handle?.close();
    this.handle = null;
  }
}
