import { NeedsTikTok } from '@/components/provenance-banner';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { MetricChart } from '@/components/metric-chart';
import { api, activeAccount } from '@/lib/api';
import type { AnalyticsComparisonEntry, AnalyticsModel } from '@/lib/types';
import {
  currencySymbol,
  formatMetric,
  formatNumber,
  formatPercent,
  formatShortDay,
  formatSignedPercent,
} from '@/lib/analytics-format';
import { CostCell } from '@/components/acquisition';
import { RangePicker } from './range-picker';

export const dynamic = 'force-dynamic';

type Kind = 'money' | 'count' | 'percent' | 'ratio';

interface Column {
  key: string;
  label: string;
  kind: Kind;
  decimals: number;
}

const LEVELS = [
  { key: 'campaign', label: 'حملات' },
  { key: 'ad_group', label: 'مجموعات إعلانية' },
  { key: 'day', label: 'أيام' },
] as const;

const TREND_METRICS: Column[] = [
  { key: 'spend', label: 'الإنفاق', kind: 'money', decimals: 2 },
  { key: 'impressions', label: 'الظهور', kind: 'count', decimals: 0 },
  { key: 'clicks', label: 'النقرات', kind: 'count', decimals: 0 },
  { key: 'ctr', label: 'نسبة النقر', kind: 'percent', decimals: 2 },
  { key: 'cpc', label: 'تكلفة النقرة', kind: 'money', decimals: 2 },
  { key: 'conversions', label: 'التحويلات', kind: 'count', decimals: 0 },
];

const BREAKDOWN_COLUMNS: Column[] = [
  { key: 'spend', label: 'الإنفاق', kind: 'money', decimals: 2 },
  { key: 'impressions', label: 'الظهور', kind: 'count', decimals: 0 },
  { key: 'clicks', label: 'النقرات', kind: 'count', decimals: 0 },
  { key: 'ctr', label: 'نسبة النقر', kind: 'percent', decimals: 2 },
  { key: 'cpc', label: 'تكلفة النقرة', kind: 'money', decimals: 2 },
  { key: 'conversions', label: 'التحويلات', kind: 'count', decimals: 0 },
  { key: 'cost_per_conversion', label: 'تكلفة التحويل', kind: 'money', decimals: 2 },
];

const TOTAL_CARDS: Column[] = [
  { key: 'spend', label: 'الإنفاق', kind: 'money', decimals: 2 },
  { key: 'impressions', label: 'الظهور', kind: 'count', decimals: 0 },
  { key: 'clicks', label: 'النقرات', kind: 'count', decimals: 0 },
  { key: 'ctr', label: 'نسبة النقر', kind: 'percent', decimals: 2 },
  { key: 'cpc', label: 'تكلفة النقرة', kind: 'money', decimals: 2 },
  { key: 'cost_per_conversion', label: 'تكلفة التحويل', kind: 'money', decimals: 2 },
];

/**
 * The same verdict the PDF and the workbook print. It says why there is no
 * comparison before it says anything about direction.
 */
function verdict(entry: AnalyticsComparisonEntry): string {
  if (entry.coverage === 'no-previous-data') return 'لا بيانات سابقة';
  if (entry.coverage === 'no-current-data') return 'لا بيانات حالية';
  if (entry.coverage === 'metric-missing') return 'بيانات ناقصة';
  if (!entry.judgeable) return 'قياس فقط';
  if (entry.better === 'better') return 'أفضل';
  if (entry.better === 'worse') return 'أسوأ';
  if (entry.better === 'flat') return 'بدون تغيير';
  return '—';
}

const ALIASES: Record<string, string> = {
  cost_per_conversion: 'costPerConversion',
  video_views: 'videoViews',
};

function readValue(row: Record<string, unknown>, key: string): number | null {
  const value = row[ALIASES[key] ?? key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function buildHref(params: {
  from: string;
  to: string;
  level: string;
  metric: string;
  sort: string;
  dir: string;
}): string {
  const search = new URLSearchParams({
    from: params.from,
    to: params.to,
    level: params.level,
    metric: params.metric,
    sort: params.sort,
    dir: params.dir,
  });
  return `/analytics?${search.toString()}`;
}

function readParam(value: string | string[] | undefined, fallback: string): string {
  if (typeof value === 'string' && value.length > 0) return value;
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
  return fallback;
}

export default async function AnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const account = await activeAccount();
  const params = await searchParams;
  const level = readParam(params.level, 'campaign');
  const metric = readParam(params.metric, 'spend');
  const sort = readParam(params.sort, 'spend');
  const dir = readParam(params.dir, 'desc');
  const from = readParam(params.from, '');
  const to = readParam(params.to, '');

  const model: AnalyticsModel | null = await api.analytics({
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    level,
    metric,
    sort,
    dir,
  });

  if (!model) {
    return (
      <Card>
        <CardContent>
          <p className="text-[12px] text-[color:var(--color-muted)]">
            تعذّر تحميل التحليلات. تحقق من الجلسة ثم أعد المحاولة.
          </p>
        </CardContent>
      </Card>
    );
  }

  const symbol = currencySymbol(model.currency);
  const current = {
    from: model.range.from,
    to: model.range.to,
    level: model.level,
    metric,
    sort,
    dir,
  };
  const trendColumn = TREND_METRICS.find((column) => column.key === metric) ?? TREND_METRICS[0]!;
  const trendPoints = model.trend.map((point) => ({
    label: formatShortDay(point.day),
    value: readValue(point as unknown as Record<string, unknown>, trendColumn.key) ?? 0,
  }));
  const exportBase = `/api/accounts/${account.id}/analytics/export`;
  const exportQuery = new URLSearchParams({
    from: current.from,
    to: current.to,
    level: current.level,
    sort: current.sort,
    dir: current.dir,
    metric: current.metric,
  });
  const firstColumnLabel =
    model.level === 'campaign' ? 'الحملة' : model.level === 'ad_group' ? 'المجموعة الإعلانية' : 'اليوم';
  // Each null cost carries its own reason; the screen lists them once instead of
  // leaving a bare "غير متاح" that looks like a missing number.
  const acquisitionNotes =
    model.level === 'day'
      ? []
      : [
          ...new Set(
            model.breakdown
              .flatMap((row) => [row.acquisition?.costPerLeadNote, row.acquisition?.costPerBookingNote])
              .filter((note): note is string => typeof note === 'string' && note.length > 0),
          ),
        ];

  return (
    <div className="flex flex-col gap-4">
      <NeedsTikTok what="التحليلات المبنية على بيانات إعلانية حقيقية" />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-base font-semibold">التحليلات</h1>
          <p className="mt-0.5 text-[11px] text-[color:var(--color-muted)]">
            {model.range.from} إلى {model.range.to} · {model.range.days} يوم · مقابل {model.previousRange.from} إلى{' '}
            {model.previousRange.to}
            {symbol ? ` · الأرقام بـ${symbol}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <RangePicker from={model.range.from} to={model.range.to} />
          <div className="flex overflow-hidden rounded-[10px] border border-[color:var(--color-line)]">
            <a
              href={`${exportBase}?${new URLSearchParams({ ...Object.fromEntries(exportQuery), format: 'xlsx' }).toString()}`}
              className="px-3 py-1.5 text-[11px] hover:bg-[color:var(--color-surface-2)]"
            >
              Excel
            </a>
            <a
              href={`${exportBase}?${new URLSearchParams({ ...Object.fromEntries(exportQuery), format: 'pdf' }).toString()}`}
              className="border-r border-[color:var(--color-line)] px-3 py-1.5 text-[11px] hover:bg-[color:var(--color-surface-2)]"
            >
              PDF
            </a>
          </div>
        </div>
      </div>

      {/* 1. totals */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        {TOTAL_CARDS.map((column) => {
          const value = readValue(model.totals as unknown as Record<string, unknown>, column.key);
          const comparison = model.comparison.find((entry) => entry.key === column.key);
          const judged = comparison?.judgeable === true;
          const tone =
            judged && comparison?.better === 'better'
              ? 'text-[color:var(--color-ok)]'
              : judged && comparison?.better === 'worse'
                ? 'text-[color:var(--color-danger)]'
                : 'text-[color:var(--color-muted)]';
          return (
            <Card key={column.key}>
              <CardContent>
                <p className="text-[11px] text-[color:var(--color-muted)]">{column.label}</p>
                <p className="tabular mt-1 text-lg font-semibold">
                  {formatMetric(value, column.kind, model.currency, column.decimals)}
                </p>
                <p className={`tabular mt-0.5 text-[10px] ${tone}`}>
                  {comparison && comparison.deltaPct !== null
                    ? `${formatSignedPercent(comparison.deltaPct)} عن الفترة السابقة`
                    : comparison
                      ? verdict(comparison)
                      : 'لا مقارنة'}
                </p>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* 2. trend */}
      <Card>
        <CardHeader>
          <CardTitle>الاتجاه اليومي — {trendColumn.label}</CardTitle>
          <div className="flex flex-wrap gap-1">
            {TREND_METRICS.map((column) => (
              <a
                key={column.key}
                href={buildHref({ ...current, metric: column.key })}
                className={
                  column.key === trendColumn.key
                    ? 'rounded-full bg-[color:var(--color-accent)] px-2.5 py-0.5 text-[10px] font-medium text-[color:var(--color-accent-ink)]'
                    : 'rounded-full px-2.5 py-0.5 text-[10px] text-[color:var(--color-muted)] hover:bg-[color:var(--color-surface-2)]'
                }
              >
                {column.label}
              </a>
            ))}
          </div>
        </CardHeader>
        <CardContent>
          {trendPoints.length > 0 ? (
            <MetricChart title={trendColumn.label} points={trendPoints} />
          ) : (
            <p className="text-[12px] text-[color:var(--color-muted)]">لا توجد أيام في هذه الفترة.</p>
          )}
        </CardContent>
      </Card>

      {/* 3. breakdown */}
      <Card>
        <CardHeader>
          <CardTitle>التفصيل حسب {firstColumnLabel}</CardTitle>
          <div className="flex overflow-hidden rounded-[10px] border border-[color:var(--color-line)]">
            {LEVELS.map((item) => (
              <a
                key={item.key}
                href={buildHref({ ...current, level: item.key })}
                className={
                  item.key === model.level
                    ? 'bg-[color:var(--color-accent)] px-3 py-1 text-[10px] font-medium text-[color:var(--color-accent-ink)]'
                    : 'px-3 py-1 text-[10px] text-[color:var(--color-muted)] hover:bg-[color:var(--color-surface-2)]'
                }
              >
                {item.label}
              </a>
            ))}
          </div>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[1180px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">{firstColumnLabel}</th>
                {BREAKDOWN_COLUMNS.map((column) => {
                  const isSorted = column.key === sort;
                  const nextDir = isSorted && dir === 'desc' ? 'asc' : 'desc';
                  return (
                    <th key={column.key} className="px-3 py-2 font-medium">
                      <a
                        href={buildHref({ ...current, sort: column.key, dir: nextDir })}
                        className={isSorted ? 'text-[color:var(--color-ink)]' : 'hover:text-[color:var(--color-ink)]'}
                      >
                        {column.label}
                        {isSorted ? (dir === 'desc' ? ' ▾' : ' ▴') : ''}
                      </a>
                    </th>
                  );
                })}
                {model.level === 'day' ? null : (
                  <>
                    <th className="px-3 py-2 font-medium">ليدز</th>
                    <th className="px-3 py-2 font-medium">تكلفة الليد</th>
                    <th className="px-3 py-2 font-medium">حجوزات</th>
                    <th className="px-3 py-2 font-medium">تكلفة الحجز</th>
                  </>
                )}
                <th className="px-3 py-2 font-medium">الحصة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {model.breakdown.map((row) => (
                <tr key={row.key} className={row.hasData ? '' : 'opacity-60'}>
                  <td className="px-4 py-2">
                    <div className="font-medium">
                      {row.name}
                      {row.source === 'ad_group' ? (
                        <span className="mr-1.5 rounded-full bg-[color:var(--color-surface-2)] px-1.5 py-0.5 text-[9px] text-[color:var(--color-warn)]">
                          من المجموعات
                        </span>
                      ) : null}
                    </div>
                    {row.parentName ? (
                      <div className="text-[10px] text-[color:var(--color-muted)]">{row.parentName}</div>
                    ) : null}
                  </td>
                  {BREAKDOWN_COLUMNS.map((column) => (
                    <td key={column.key} className="tabular px-3 py-2">
                      {row.hasData
                        ? formatMetric(
                            readValue(row.totals as unknown as Record<string, unknown>, column.key),
                            column.kind,
                            model.currency,
                            column.decimals,
                          )
                        : '—'}
                    </td>
                  ))}
                  {model.level === 'day' ? null : (
                    <>
                      <td className="tabular px-3 py-2">{row.acquisition ? row.acquisition.leads : '—'}</td>
                      <td className="tabular px-3 py-2">
                        <CostCell value={row.acquisition?.costPerLead} note={row.acquisition?.costPerLeadNote} />
                      </td>
                      <td className="tabular px-3 py-2">{row.acquisition ? row.acquisition.bookings : '—'}</td>
                      <td className="tabular px-3 py-2">
                        <CostCell value={row.acquisition?.costPerBooking} note={row.acquisition?.costPerBookingNote} />
                      </td>
                    </>
                  )}
                  <td className="tabular px-3 py-2 text-[color:var(--color-muted)]">
                    {row.hasData && model.totals.spend > 0 ? formatPercent(row.shareOfSpend * 100, 1) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {model.breakdown.length === 0 ? (
            <p className="p-4 text-[12px] text-[color:var(--color-muted)]">لا صفوف في هذه الفترة.</p>
          ) : null}
          {model.level === 'day' ? null : (
            <div className="border-t border-[color:var(--color-line)] px-4 py-2 text-[11px] text-[color:var(--color-muted)]">
              <p>
                ليدز آخر لمسة فقط، والحجوزات المؤكدة غير المؤرشفة: الليد الواحد يُحسب مرة واحدة لكل عميل، والحجز يُنسب
                للحملة المسجّلة عليه. التكلفة = الإنفاق ÷ العدد، وتظهر «غير متاح» إذا لم يكن الإنفاق مسجّلًا أو لم يوجد
                ما يُقسم عليه.
              </p>
              {acquisitionNotes.length > 0 ? (
                <ul className="mt-1 list-disc pr-4">
                  {acquisitionNotes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          )}
        </CardContent>
      </Card>

      {/* 4. comparison */}
      <Card>
        <CardHeader>
          <CardTitle>الفترة الحالية مقابل السابقة</CardTitle>
          <span className="text-[11px] text-[color:var(--color-muted)]">
            {model.previousRange.from} → {model.previousRange.to} ({model.previousRange.days} يوم) ·{' '}
            {model.previousRowCount === 0 ? 'لا قياسات في الفترة السابقة' : `${formatNumber(model.previousRowCount)} صفًّا`}
          </span>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[720px] text-right text-[12px]">
            <thead className="text-[11px] text-[color:var(--color-muted)]">
              <tr className="border-b border-[color:var(--color-line)]">
                <th className="px-4 py-2 font-medium">المؤشر</th>
                <th className="px-3 py-2 font-medium">الفترة الحالية</th>
                <th className="px-3 py-2 font-medium">الفترة السابقة</th>
                <th className="px-3 py-2 font-medium">الفرق</th>
                <th className="px-3 py-2 font-medium">النسبة</th>
                <th className="px-3 py-2 font-medium">الحكم</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[color:var(--color-line)]">
              {model.comparison.map((entry) => {
                const tone =
                  entry.judgeable && entry.better === 'better'
                    ? 'text-[color:var(--color-ok)]'
                    : entry.judgeable && entry.better === 'worse'
                      ? 'text-[color:var(--color-danger)]'
                      : 'text-[color:var(--color-muted)]';
                const decimals = entry.kind === 'count' ? 0 : 2;
                return (
                  <tr key={entry.key}>
                    <td className="px-4 py-2">{entry.label}</td>
                    <td className="tabular px-3 py-2">
                      {formatMetric(entry.current, entry.kind, model.currency, decimals)}
                    </td>
                    <td className="tabular px-3 py-2 text-[color:var(--color-muted)]">
                      {formatMetric(entry.previous, entry.kind, model.currency, decimals)}
                    </td>
                    <td className="tabular px-3 py-2">
                      {entry.delta === null
                        ? '—'
                        : `${entry.delta > 0 ? '+' : entry.delta < 0 ? '−' : ''}${formatMetric(
                            Math.abs(entry.delta),
                            entry.kind,
                            model.currency,
                            decimals,
                          )}`}
                    </td>
                    <td className={`tabular px-3 py-2 ${tone}`}>{formatSignedPercent(entry.deltaPct)}</td>
                    <td className={`px-3 py-2 text-[11px] ${tone}`}>{verdict(entry)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {model.notes.length > 0 ? (
        <Card>
          <CardContent className="flex flex-col gap-1.5">
            {model.notes.map((note, index) => (
              <p
                key={index}
                className={
                  note.kind === 'warning'
                    ? 'text-[11px] text-[color:var(--color-warn)]'
                    : 'text-[11px] text-[color:var(--color-muted)]'
                }
              >
                {note.text}
              </p>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <p className="text-[10px] text-[color:var(--color-muted)]">
        المصدر: جدول القياس metric_snapshots وجداول الحملات والمجموعات. الإجمالي يُجمع من مستوى واحد لكل يوم
        ({model.baseLevel === 'campaign'
          ? 'الحملة'
          : model.baseLevel === 'ad_group'
            ? 'المجموعة الإعلانية'
            : model.baseLevel === 'mixed'
              ? `مختلط: ${formatNumber(model.grainRows.campaign)} صفًّا من الحملات و${formatNumber(model.grainRows.adGroup)} من المجموعات`
              : 'لا يوجد'}) حتى لا يتكرر نفس الإنفاق مرتين. عدد الصفوف بلا قياسات: {formatNumber(model.emptyRows)}.
      </p>
    </div>
  );
}
