import { describe, expect, it } from 'vitest';
import { isIncompleteCoverage } from '../src/processors/rules-evaluator';

/**
 * The rules evaluator turns a campaign's numbers into proposals. A campaign
 * whose counters come from a partial ad-group slice, or from two grains, is not
 * a measured total and must never reach the rules.
 */
describe('incomplete coverage is not evaluable', () => {
  it('accepts a campaign measured from its own rows', () => {
    expect(isIncompleteCoverage({ id: 'camp_a', partial_coverage: false, mixed_coverage: false })).toBe(false);
  });

  it('rejects a campaign resting on a partial group slice', () => {
    expect(isIncompleteCoverage({ id: 'camp_a', partial_coverage: true, mixed_coverage: false })).toBe(true);
  });

  it('rejects a campaign whose metrics come from two grains', () => {
    expect(isIncompleteCoverage({ id: 'camp_a', partial_coverage: false, mixed_coverage: true })).toBe(true);
  });

  it('treats an unknown flag as not proven incomplete, but a mixed flag always rejects', () => {
    expect(isIncompleteCoverage({ id: 'camp_a', partial_coverage: null, mixed_coverage: null })).toBe(false);
    expect(isIncompleteCoverage({ id: 'camp_a', partial_coverage: null, mixed_coverage: true })).toBe(true);
  });
});
