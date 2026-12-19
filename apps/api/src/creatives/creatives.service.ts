import { Inject, Injectable } from '@nestjs/common';
import { ads, creativePolicyChecks, policyRules, type Database } from '@raqeem/db';
import { NotFoundError, ValidationError, newId } from '@raqeem/shared';
import { and, desc, eq, sql } from 'drizzle-orm';
import { AuditService } from '../audit/audit.service';
import { DB } from '../common/tokens';

type Row = Record<string, unknown>;

export interface CreativeRow {
  id: string;
  name: string;
  status: string;
  type: string | null;
  hook: string | null;
  cta: string | null;
  fatigue: number | null;
  duration: number | null;
  campaignId: string | null;
  policyStatus: 'unchecked' | 'passed' | 'warning' | 'blocked';
  policyCheckedAt: string | null;
  issueCount: number;
  /** Internal drafts are ours to edit; a synced TikTok ad is not. */
  isDraft: boolean;
}

export interface DraftInput {
  name?: string;
  type?: string;
  hook?: string;
  cta?: string;
  duration?: number | null;
  fatigue?: number | null;
  campaignId?: string | null;
}

export interface RuleInput {
  code?: string;
  category?: string;
  severity?: string;
  titleAr?: string;
  descriptionAr?: string;
  pattern?: string;
  active?: boolean;
}

const RULE_CATEGORIES = ['health', 'claims', 'pricing', 'pressure', 'contact', 'comparison', 'other'];
const DRAFT_TYPES = ['video', 'image'];
const RULE_CODE = /^[a-z][a-z0-9_]{2,39}$/;

export interface PolicyIssue {
  adId: string;
  adName: string;
  ruleCode: string;
  title: string;
  severity: 'block' | 'warn';
  matchedText: string | null;
  checkedAt: string;
}

/**
 * The creative library and the policy gate. The gate is data: it reads the rule
 * table and matches every rule against the ad's own copy, then stores one row per
 * rule the creative broke. Nothing here talks to TikTok.
 */
@Injectable()
export class CreativesService {
  constructor(
    @Inject(DB) private readonly database: Database,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async list(adAccountId: string): Promise<CreativeRow[]> {
    const rows = (await this.database.execute(sql`
      select a.id,
             a.name,
             a.status,
             a.creative->>'type' as type,
             a.creative->>'hook' as hook,
             a.creative->>'cta' as cta,
             (a.creative->>'fatigue')::float as fatigue,
             (a.creative->>'duration')::float as duration,
             g.campaign_id as campaign_id,
             c.checked_at as checked_at,
             coalesce(c.issues, 0)::int as issue_count,
             coalesce(c.verdict, 'unchecked') as verdict,
             coalesce(a.creative->>'source', 'tiktok') as source
      from ads a
      left join ad_groups g on g.id = a.ad_group_id
      left join lateral (
        select max(checked_at) as checked_at,
               count(*) as issues,
               case
                 when bool_or(verdict = 'block') then 'blocked'
                 when bool_or(verdict = 'warn') then 'warning'
                 else 'passed'
               end as verdict
        from creative_policy_checks p
        where p.ad_id = a.id
          and p.checked_at = (select max(checked_at) from creative_policy_checks q where q.ad_id = a.id)
      ) c on true
      where a.ad_account_id = ${adAccountId}
      order by a.name
    `)) as unknown as Row[];

    return rows.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      status: String(row.status),
      type: (row.type as string | null) ?? null,
      hook: (row.hook as string | null) ?? null,
      cta: (row.cta as string | null) ?? null,
      fatigue: row.fatigue === null ? null : Number(row.fatigue),
      duration: row.duration === null ? null : Number(row.duration),
      campaignId: (row.campaign_id as string | null) ?? null,
      policyStatus: (row.verdict as CreativeRow['policyStatus']) ?? 'unchecked',
      policyCheckedAt: row.checked_at ? new Date(String(row.checked_at)).toISOString() : null,
      issueCount: Number(row.issue_count ?? 0),
      isDraft: String(row.source) === 'internal',
    }));
  }

  async rules() {
    return this.database
      .select()
      .from(policyRules)
      .orderBy(desc(policyRules.severity), policyRules.code);
  }

  async issues(adAccountId: string): Promise<PolicyIssue[]> {
    const rows = (await this.database.execute(sql`
      select p.ad_id, a.name as ad_name, p.rule_code, r.title_ar, p.verdict, p.matched_text, p.checked_at
      from creative_policy_checks p
      join ads a on a.id = p.ad_id
      join policy_rules r on r.code = p.rule_code
      where p.ad_account_id = ${adAccountId}
        and p.checked_at = (select max(checked_at) from creative_policy_checks q where q.ad_id = p.ad_id)
        and p.verdict <> 'pass'
      order by p.checked_at desc, a.name
      limit 100
    `)) as unknown as Row[];

    return rows.map((row) => ({
      adId: String(row.ad_id),
      adName: String(row.ad_name),
      ruleCode: String(row.rule_code),
      title: String(row.title_ar),
      severity: row.verdict as 'block' | 'warn',
      matchedText: (row.matched_text as string | null) ?? null,
      checkedAt: new Date(String(row.checked_at)).toISOString(),
    }));
  }

  /** Runs every active rule against one ad and stores what it found. */
  async check(adAccountId: string, adId: string, actorId: string, requestId?: string) {
    const [ad] = (await this.database.execute(sql`
      select id, name, coalesce(creative->>'hook', '') as hook, coalesce(creative->>'cta', '') as cta
      from ads
      where id = ${adId} and ad_account_id = ${adAccountId}
      limit 1
    `)) as unknown as Row[];
    if (!ad) throw new Error(`Creative ${adId} not found in ${adAccountId}`);

    const text = [ad.name, ad.hook, ad.cta].filter(Boolean).join(' ');
    const matches = (await this.database.execute(sql`
      select code, severity, title_ar, (regexp_match(${text}, pattern))[1] as matched
      from policy_rules
      where active
    `)) as unknown as Row[];

    const hit = matches.filter((rule) => rule.matched);
    const verdict = hit.some((rule) => rule.severity === 'block')
      ? 'blocked'
      : hit.length > 0
        ? 'warning'
        : 'passed';
    const checkedAt = new Date();

    await this.database
      .delete(creativePolicyChecks)
      .where(and(eq(creativePolicyChecks.adId, adId), eq(creativePolicyChecks.adAccountId, adAccountId)));

    const rows = hit.map((rule) => ({
      id: newId('pc'),
      adAccountId,
      adId,
      ruleCode: String(rule.code),
      verdict: (rule.severity === 'block' ? 'block' : 'warn') as 'block' | 'warn',
      matchedText: String(rule.matched),
      checkedAt,
    }));
    if (rows.length === 0) {
      rows.push({
        id: newId('pc'),
        adAccountId,
        adId,
        ruleCode: 'none',
        verdict: 'pass' as never,
        matchedText: null as never,
        checkedAt,
      });
    }
    await this.database.insert(creativePolicyChecks).values(rows);

    await this.audit.record({
      actorType: 'user',
      actorId,
      action: 'creative.policy_checked',
      entityType: 'creative',
      entityId: adId,
      adAccountId,
      after: { verdict, issues: hit.map((rule) => String(rule.code)) },
      metadata: { rulesEvaluated: matches.length },
      requestId,
    });

    return { adId, verdict, issues: hit.map((rule) => ({ code: String(rule.code), severity: rule.severity, matched: String(rule.matched) })) };
  }

  /** A draft is internal copy only: nothing here reaches TikTok. */
  async createDraft(adAccountId: string, input: DraftInput, actorId: string, requestId?: string) {
    const name = (input.name ?? '').trim();
    if (name.length < 3) throw new ValidationError('A creative needs a name of at least 3 characters');
    const type = DRAFT_TYPES.includes(String(input.type)) ? String(input.type) : 'video';
    const hook = (input.hook ?? '').trim();
    const cta = (input.cta ?? '').trim();
    if (!hook && !cta) throw new ValidationError('Give the draft a hook or a call to action so the policy gate has copy to read');

    const campaignId = (input.campaignId ?? '').trim() || null;
    const groups = (await this.database.execute(sql`
      select g.id, g.campaign_id
      from ad_groups g
      where g.ad_account_id = ${adAccountId}
        ${campaignId ? sql`and g.campaign_id = ${campaignId}` : sql``}
      order by g.id
      limit 1
    `)) as unknown as Row[];
    const group = groups[0];
    if (!group) {
      throw new ValidationError(
        campaignId
          ? 'That campaign has no ad group yet; a draft has to live in one'
          : 'This account has no ad group yet; create a campaign with an ad group first',
      );
    }

    const id = newId('ad');
    const creative = {
      type,
      hook,
      cta,
      duration: input.duration ?? null,
      fatigue: input.fatigue ?? null,
      source: 'internal',
      draft: true,
    };
    await this.database.insert(ads).values({
      id,
      adGroupId: String(group.id),
      adAccountId,
      name,
      status: 'DRAFT',
      creative,
      syncedAt: new Date(),
    });

    await this.audit.record({
      actorType: 'user',
      actorId,
      action: 'creative.draft_created',
      entityType: 'creative',
      entityId: id,
      adAccountId,
      before: null,
      after: { name, status: 'DRAFT', ...creative },
      metadata: { campaignId: group.campaign_id },
      requestId,
    });

    return { id, name, status: 'DRAFT', isDraft: true, ...creative };
  }

  /**
   * Edits an internal draft. A synced TikTok ad is refused rather than
   * overwritten: the library shows what the platform has, and a local edit to it
   * would be a lie about the ad that is actually running.
   */
  async updateDraft(adAccountId: string, adId: string, input: DraftInput, actorId: string, requestId?: string) {
    const rows = (await this.database.execute(sql`
      select id, name, status, creative, coalesce(creative->>'source', 'tiktok') as source
      from ads
      where id = ${adId} and ad_account_id = ${adAccountId}
      limit 1
    `)) as unknown as Row[];
    const current = rows[0];
    if (!current) throw new NotFoundError('That creative is not on this account');
    if (String(current.source) !== 'internal') {
      throw new ValidationError('This creative came from TikTok and is read-only here; only internal drafts can be edited');
    }

    const before = { name: String(current.name), ...(current.creative as Record<string, unknown>) };
    const name = input.name === undefined ? String(current.name) : input.name.trim();
    if (name.length < 3) throw new ValidationError('A creative needs a name of at least 3 characters');
    const previous = current.creative as Record<string, unknown>;
    const creative = {
      ...previous,
      type: input.type === undefined ? previous.type : DRAFT_TYPES.includes(String(input.type)) ? String(input.type) : previous.type,
      hook: input.hook === undefined ? previous.hook : input.hook.trim(),
      cta: input.cta === undefined ? previous.cta : input.cta.trim(),
      duration: input.duration === undefined ? previous.duration : input.duration,
      fatigue: input.fatigue === undefined ? previous.fatigue : input.fatigue,
      source: 'internal',
      draft: true,
    };
    if (!creative.hook && !creative.cta) {
      throw new ValidationError('Give the draft a hook or a call to action so the policy gate has copy to read');
    }

    await this.database
      .update(ads)
      .set({ name, creative, syncedAt: new Date() })
      .where(and(eq(ads.id, adId), eq(ads.adAccountId, adAccountId)));

    await this.audit.record({
      actorType: 'user',
      actorId,
      action: 'creative.draft_updated',
      entityType: 'creative',
      entityId: adId,
      adAccountId,
      before,
      after: { name, ...creative },
      metadata: {},
      requestId,
    });

    return { id: adId, name, isDraft: true, ...creative };
  }

  /** A rule pattern is a Postgres regex; it is compiled once here so a bad one never lands. */
  private async assertPattern(pattern: string): Promise<void> {
    if (!pattern.trim()) throw new ValidationError('A rule needs a pattern');
    try {
      await this.database.execute(sql`select ''::text ~ ${pattern} as ok`);
    } catch {
      throw new ValidationError('That pattern is not a valid regular expression');
    }
  }

  async createRule(input: RuleInput, actorId: string, requestId?: string) {
    const code = (input.code ?? '').trim().toLowerCase();
    if (!RULE_CODE.test(code)) {
      throw new ValidationError('A rule code is lowercase letters, digits and underscores, 3 to 40 characters');
    }
    const category = String(input.category ?? 'other');
    if (!RULE_CATEGORIES.includes(category)) throw new ValidationError('Unknown rule category');
    const severity = String(input.severity ?? '');
    if (severity !== 'block' && severity !== 'warn') throw new ValidationError('A rule is either block or warn');
    const titleAr = (input.titleAr ?? '').trim();
    const descriptionAr = (input.descriptionAr ?? '').trim();
    if (!titleAr) throw new ValidationError('A rule needs a title');
    const pattern = (input.pattern ?? '').trim();
    await this.assertPattern(pattern);

    const existing = await this.database.select().from(policyRules).where(eq(policyRules.code, code)).limit(1);
    if (existing.length > 0) throw new ValidationError('A rule with that code already exists');

    await this.database.insert(policyRules).values({
      code,
      category,
      severity: severity as 'block' | 'warn',
      titleAr,
      descriptionAr,
      pattern,
      active: input.active ?? true,
    });

    await this.audit.record({
      actorType: 'user',
      actorId,
      action: 'policy_rule.created',
      entityType: 'policy_rule',
      entityId: code,
      before: null,
      after: { code, category, severity, titleAr, descriptionAr, pattern, active: input.active ?? true },
      metadata: {},
      requestId,
    });

    return { code, category, severity, titleAr, descriptionAr, pattern, active: input.active ?? true };
  }

  async updateRule(code: string, input: RuleInput, actorId: string, requestId?: string) {
    const [current] = await this.database.select().from(policyRules).where(eq(policyRules.code, code)).limit(1);
    if (!current) throw new NotFoundError('That rule does not exist');

    const pattern = input.pattern === undefined ? current.pattern : input.pattern.trim();
    if (input.pattern !== undefined) await this.assertPattern(pattern);
    const severity = input.severity === undefined ? current.severity : String(input.severity);
    if (severity !== 'block' && severity !== 'warn') throw new ValidationError('A rule is either block or warn');
    const category = input.category === undefined ? current.category : String(input.category);
    if (!RULE_CATEGORIES.includes(category)) throw new ValidationError('Unknown rule category');

    const next = {
      category,
      severity: severity as 'block' | 'warn',
      titleAr: input.titleAr === undefined ? current.titleAr : input.titleAr.trim(),
      descriptionAr: input.descriptionAr === undefined ? current.descriptionAr : input.descriptionAr.trim(),
      pattern,
      active: input.active === undefined ? current.active : input.active,
    };
    if (!next.titleAr) throw new ValidationError('A rule needs a title');

    await this.database.update(policyRules).set(next).where(eq(policyRules.code, code));

    await this.audit.record({
      actorType: 'user',
      actorId,
      action: 'policy_rule.updated',
      entityType: 'policy_rule',
      entityId: code,
      before: { ...current },
      after: { ...next },
      metadata: { changed: Object.keys(next).filter((key) => (current as Record<string, unknown>)[key] !== (next as Record<string, unknown>)[key]) },
      requestId,
    });

    return { code, ...next };
  }
}
