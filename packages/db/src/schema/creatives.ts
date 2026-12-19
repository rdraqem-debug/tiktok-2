import { boolean, index, pgEnum, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

/** How hard a policy rule is: `block` stops the creative, `warn` asks a human. */
export const policySeverity = pgEnum('policy_severity', ['block', 'warn']);
export const policyVerdict = pgEnum('policy_verdict', ['pass', 'warn', 'block']);

/** The rule table the policy gate judges ad copy with. Editable data, not code. */
export const policyRules = pgTable('policy_rules', {
  code: text('code').primaryKey(),
  category: text('category').notNull(),
  severity: policySeverity('severity').notNull(),
  titleAr: text('title_ar').notNull(),
  descriptionAr: text('description_ar').notNull(),
  pattern: text('pattern').notNull(),
  active: boolean('active').notNull().default(true),
});

/** One row per rule a creative broke at the moment it was checked. */
export const creativePolicyChecks = pgTable(
  'creative_policy_checks',
  {
    id: text('id').primaryKey(),
    adAccountId: text('ad_account_id').notNull(),
    adId: text('ad_id').notNull(),
    ruleCode: text('rule_code').notNull(),
    verdict: policyVerdict('verdict').notNull(),
    matchedText: text('matched_text'),
    checkedAt: timestamp('checked_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('creative_policy_checks_ad_idx').on(table.adId, table.checkedAt),
    index('creative_policy_checks_account_idx').on(table.adAccountId, table.checkedAt),
  ],
);
