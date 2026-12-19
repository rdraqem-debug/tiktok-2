/**
 * Column detection from the header row, not a fixed layout: TikTok renames and
 * reorders its export columns between report types, and adds ones we ignore.
 * Every alias is lower-cased and stripped of punctuation before matching.
 */

export type FieldName =
  | 'date'
  | 'campaignName'
  | 'campaignId'
  | 'adGroupName'
  | 'adName'
  | 'spend'
  | 'impressions'
  | 'clicks'
  | 'conversions'
  | 'reach'
  | 'frequency'
  | 'currency'
  | 'ctr'
  | 'cpc'
  | 'cpm'
  | 'videoViews';

/** The metrics that become metric_snapshots rows, in the names the pages read. */
export const METRIC_FIELDS: FieldName[] = [
  'spend',
  'impressions',
  'clicks',
  'conversions',
  'reach',
  'frequency',
  'videoViews',
];

const ALIASES: Record<FieldName, string[]> = {
  date: ['date', 'day', 'stat date', 'statdate', 'report date', 'date range'],
  campaignName: ['campaign name', 'campaign', 'campaign_name'],
  campaignId: ['campaign id', 'campaignid', 'campaign id (id)'],
  adGroupName: ['ad group name', 'adgroup name', 'ad group'],
  adName: ['ad name', 'ad'],
  spend: ['spend', 'cost', 'amount spent', 'spend (sar)', 'spend (usd)'],
  impressions: ['impressions', 'impression', 'impressions (impressions)'],
  clicks: ['clicks', 'clicks (all)', 'clicks(all)', 'link clicks'],
  conversions: ['conversions', 'conversion', 'results', 'complete payment'],
  reach: ['reach'],
  frequency: ['frequency', 'frequency '],
  currency: ['currency', 'currency code'],
  ctr: ['ctr', 'ctr (all)', 'click-through rate'],
  cpc: ['cpc', 'cost per click'],
  cpm: ['cpm', 'cost per 1000 impressions'],
  videoViews: ['video views', 'video plays', 'views'],
};

/**
 * Ratios the reader computes from stored counters. Recognised so the preview can
 * name them, never written: a stored CTR would later be summed with counters.
 */
const DERIVED_RATIOS: FieldName[] = ['ctr', 'cpc', 'cpm'];

function normalise(header: string): string {
  return header
    .toLowerCase()
    .replace(/[\u200f\u200e]/g, '')
    .replace(/[_()[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface ColumnLayout {
  /** Field to header index. A missing field is absent from the map. */
  columns: Partial<Record<FieldName, number>>;
  /** Headers we understood, in file order, with the field each one maps to. */
  recognised: Array<{ header: string; field: FieldName }>;
  /** Headers we did not understand; kept so the preview can list them. */
  ignored: string[];
  missing: string[];
}

/** `date`, `spend`, and a way to name the campaign are the only hard requirements. */
export function requiredMissing(layout: ColumnLayout): string[] {
  const missing: string[] = [];
  if (layout.columns.date === undefined) missing.push('date');
  if (layout.columns.spend === undefined) missing.push('spend');
  if (layout.columns.campaignName === undefined && layout.columns.campaignId === undefined) {
    missing.push('campaign name or campaign id');
  }
  return missing;
}

export function detectLayout(headers: string[]): ColumnLayout {
  const columns: Partial<Record<FieldName, number>> = {};
  const recognised: Array<{ header: string; field: FieldName }> = [];
  const ignored: string[] = [];

  headers.forEach((header, index) => {
    const key = normalise(header);
    let matched: FieldName | undefined;
    for (const [field, aliases] of Object.entries(ALIASES) as Array<[FieldName, string[]]>) {
      if (aliases.includes(key) || key.startsWith(`${field.toLowerCase()} `)) {
        matched = field;
        break;
      }
    }
    if (!matched) {
      // TikTok writes the unit into the header: "Spend (SAR)", "Clicks (all)".
      for (const [field, aliases] of Object.entries(ALIASES) as Array<[FieldName, string[]]>) {
        if (aliases.some((alias) => key.startsWith(`${alias} `) || key === alias)) {
          matched = field;
          break;
        }
      }
    }
    if (matched && DERIVED_RATIOS.includes(matched)) {
      ignored.push(header.trim());
      return;
    }
    if (matched && columns[matched] === undefined) {
      columns[matched] = index;
      recognised.push({ header: header.trim(), field: matched });
    } else if (matched) {
      ignored.push(header.trim());
    } else if (header.trim() !== '') {
      ignored.push(header.trim());
    }
  });

  const layout: ColumnLayout = { columns, recognised, ignored, missing: [] };
  layout.missing = requiredMissing(layout);
  return layout;
}
