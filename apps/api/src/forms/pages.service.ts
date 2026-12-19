import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Database } from '@raqeem/db';
import { newId, type Logger } from '@raqeem/shared';
import { AuditService } from '../audit/audit.service';
import { DB, LOGGER } from '../common/tokens';

type Row = Record<string, unknown>;
function rows(result: unknown): Row[] {
  return (result as Row[]) ?? [];
}

/** Landing pages are rendered from a fixed block set, never from free HTML. */
@Injectable()
export class PagesService {
  constructor(
    @Inject(DB) private readonly database: Database,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async list(adAccountId: string) {
    const list = rows(
      await this.database.execute(sql`
        select p.*, (select name from lead_forms f where f.id = p.form_id) as form_name
          from landing_pages p where p.ad_account_id = ${adAccountId}
         order by p.created_at desc limit 200
      `),
    );
    return list.map((row) => this.map(row));
  }

  async detail(adAccountId: string, id: string) {
    const found = rows(
      await this.database.execute(sql`select * from landing_pages where id = ${id} and ad_account_id = ${adAccountId} limit 1`),
    )[0];
    if (!found) throw new NotFoundException(`page ${id} not found`);
    return this.map(found);
  }

  async create(adAccountId: string, input: Record<string, unknown>, actor: string) {
    const id = newId('pg');
    const existing = rows(
      await this.database.execute(sql`select id from landing_pages where slug = ${String(input.slug)} limit 1`),
    );
    if (existing.length > 0) throw new Error('هذا العنوان مستخدم لصفحة أخرى');
    await this.database.execute(sql`
      insert into landing_pages (id, ad_account_id, slug, title, blocks, form_id, seo_title, seo_description, created_by)
      values (${id}, ${adAccountId}, ${String(input.slug)}, ${String(input.title)},
              ${JSON.stringify(input.blocks ?? [])}::jsonb, ${input.formId ? String(input.formId) : null},
              ${input.seoTitle ? String(input.seoTitle) : null}, ${input.seoDescription ? String(input.seoDescription) : null}, ${actor})
    `);
    await this.audit.record({
      actorType: 'user', actorId: actor, action: 'page.created', entityType: 'landing_page', entityId: id,
      adAccountId, after: { slug: input.slug },
    });
    return this.detail(adAccountId, id);
  }

  async update(adAccountId: string, id: string, input: Record<string, unknown>, actor: string) {
    const found = rows(
      await this.database.execute(sql`select * from landing_pages where id = ${id} and ad_account_id = ${adAccountId} limit 1`),
    )[0];
    if (!found) throw new NotFoundException(`page ${id} not found`);
    await this.database.execute(sql`
      update landing_pages set
        title = ${input.title ? String(input.title) : String(found.title)},
        blocks = ${JSON.stringify(input.blocks ?? found.blocks)}::jsonb,
        form_id = ${input.formId !== undefined ? (input.formId ? String(input.formId) : null) : found.form_id},
        seo_title = ${input.seoTitle !== undefined ? (input.seoTitle ? String(input.seoTitle) : null) : found.seo_title},
        seo_description = ${input.seoDescription !== undefined ? (input.seoDescription ? String(input.seoDescription) : null) : found.seo_description},
        status = ${input.status ? String(input.status) : String(found.status)},
        published_at = ${String(input.status ?? '') === 'live' ? sql`now()` : sql`published_at`}
       where id = ${id} and ad_account_id = ${adAccountId}
    `);
    return this.detail(adAccountId, id);
  }

  /** The public page: live only, and 404 for anything else. */
  async publicPage(slug: string) {
    const found = rows(
      await this.database.execute(sql`
        select p.id, p.slug, p.title, p.blocks, p.seo_title, p.seo_description, p.status, f.public_key, f.id as form_id
          from landing_pages p left join lead_forms f on f.id = p.form_id
         where p.slug = ${slug} and p.status = 'live' limit 1
      `),
    )[0];
    // A draft and an unknown slug are the same answer to the public: 404.
    if (!found) throw new NotFoundException('page not found');
    return {
      id: String(found.id),
      slug: String(found.slug),
      title: String(found.title),
      blocks: found.blocks ?? [],
      seoTitle: found.seo_title ? String(found.seo_title) : null,
      seoDescription: found.seo_description ? String(found.seo_description) : null,
      formPublicKey: found.public_key ? String(found.public_key) : null,
    };
  }

  private map(row: Row) {
    return {
      id: String(row.id),
      slug: String(row.slug),
      title: String(row.title),
      blocks: row.blocks ?? [],
      formId: row.form_id ? String(row.form_id) : null,
      formName: row.form_name ? String(row.form_name) : null,
      seoTitle: row.seo_title ? String(row.seo_title) : null,
      seoDescription: row.seo_description ? String(row.seo_description) : null,
      status: String(row.status),
      publishedAt: row.published_at ? new Date(String(row.published_at)).toISOString() : null,
      createdAt: new Date(String(row.created_at)).toISOString(),
    };
  }
}
