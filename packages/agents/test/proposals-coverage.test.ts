import { describe, expect, it, vi } from 'vitest';
import { assertMeasuredCoverage } from '../src/tools/proposals';

type Row = { n: number; partial: boolean | null; mixed: boolean | null };

function ctxReturning(rows: Row[]) {
  const execute = vi.fn(async () => rows);
  return { ctx: { db: { execute } } as never, execute };
}

const covered: Row = { n: 40, partial: false, mixed: false };

describe('assertMeasuredCoverage', () => {
  it('refuses a campaign whose window includes a partial day', async () => {
    const { ctx } = ctxReturning([{ n: 7, partial: true, mixed: false }]);
    await expect(assertMeasuredCoverage(ctx, 'acct_ksa_demo', 'campaign', 'cmp_1')).rejects.toThrow(
      /partial or mixed coverage/,
    );
  });

  it('refuses a campaign answered by both campaign and group rows on the same day', async () => {
    const { ctx } = ctxReturning([{ n: 7, partial: false, mixed: true }]);
    await expect(assertMeasuredCoverage(ctx, 'acct_ksa_demo', 'campaign', 'cmp_1')).rejects.toThrow(
      /partial or mixed coverage/,
    );
  });

  it('refuses a campaign with no measured rows at all (unknown coverage)', async () => {
    const { ctx } = ctxReturning([]);
    await expect(assertMeasuredCoverage(ctx, 'acct_ksa_demo', 'campaign', 'cmp_1')).rejects.toThrow(
      /coverage is unknown/,
    );
  });

  it('refuses an ad-group proposal when the account window has partial coverage', async () => {
    const { ctx, execute } = ctxReturning([{ n: 90, partial: true, mixed: false }]);
    await expect(assertMeasuredCoverage(ctx, 'acct_ksa_demo', 'ad_group', 'adg_1')).rejects.toThrow(
      /not built on measured totals/,
    );
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('refuses an account proposal when the account window has mixed coverage', async () => {
    const { ctx } = ctxReturning([{ n: 90, partial: false, mixed: true }]);
    await expect(assertMeasuredCoverage(ctx, 'acct_ksa_demo', 'account', 'acct_ksa_demo')).rejects.toThrow(
      /not built on measured totals/,
    );
  });

  it('refuses an account proposal when the account has no measured rows (unknown coverage)', async () => {
    const { ctx } = ctxReturning([{ n: 0, partial: null, mixed: null }]);
    await expect(assertMeasuredCoverage(ctx, 'acct_ksa_demo', 'account', 'acct_ksa_demo')).rejects.toThrow(
      /coverage is unknown/,
    );
  });

  it('allows a campaign whose window is fully covered', async () => {
    const { ctx } = ctxReturning([covered]);
    await expect(assertMeasuredCoverage(ctx, 'acct_ksa_demo', 'campaign', 'cmp_1')).resolves.toBeUndefined();
  });

  it('allows an account proposal whose whole window is fully covered', async () => {
    const { ctx } = ctxReturning([covered]);
    await expect(
      assertMeasuredCoverage(ctx, 'acct_ksa_demo', 'account', 'acct_ksa_demo'),
    ).resolves.toBeUndefined();
  });

  it('scopes a campaign proposal to that campaign and anything else to the account', async () => {
    const { ctx, execute } = ctxReturning([covered]);
    await assertMeasuredCoverage(ctx, 'acct_ksa_demo', 'campaign', 'cmp_1');
    const campaignSql = String(JSON.stringify((execute.mock.calls[0] as unknown[])[0]));
    expect(campaignSql).toContain('cmp_1');
    await assertMeasuredCoverage(ctx, 'acct_ksa_demo', 'ad_group', 'adg_1');
    const accountSql = String(JSON.stringify((execute.mock.calls[1] as unknown[])[0]));
    expect(accountSql).toContain('acct_ksa_demo');
    expect(accountSql).not.toContain('adg_1');
  });
});
