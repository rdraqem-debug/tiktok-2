import ExcelJS from 'exceljs';
import { BREAKDOWN_COLUMNS, COMPARISON_ORDER, metricSpec, readMetric } from '../metrics';
import { verdictLabel } from '../compare';
import { excelNumberFormat, formatDateTime } from '../format';
import { levelLabel } from '../aggregate';
import type { MetricKind, ReportModel } from '../types';

const HEADER_FILL = 'FF101820';
const HEADER_TEXT = 'FFFFFFFF';
const STRIPE = 'FFF3F6FA';

function styleHeader(row: ExcelJS.Row): void {
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: HEADER_TEXT }, size: 10 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEADER_FILL } };
    cell.alignment = { horizontal: 'right', vertical: 'middle' };
    cell.border = { bottom: { style: 'thin', color: { argb: 'FFD7DEE8' } } };
  });
  row.height = 20;
}

function valueCell(cell: ExcelJS.Cell, kind: MetricKind, currency: string, decimals: number): void {
  cell.numFmt = excelNumberFormat(kind, currency);
  cell.alignment = { horizontal: 'left' };
  if (kind === 'money' || kind === 'ratio') cell.numFmt = excelNumberFormat(kind, currency);
  if (kind === 'count') cell.numFmt = excelNumberFormat('count');
  if (kind === 'percent') cell.numFmt = excelNumberFormat('percent');
  void decimals;
}

/**
 * The workbook mirrors the screen: the same period, the same rows, the same
 * order, the same currency. A number that is missing in the data is left as an
 * em dash, never as zero.
 */
export async function buildReportXlsx(model: ReportModel): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'رقيم — منصة تشغيل إعلانات تيك توك';
  workbook.created = new Date(model.generatedAt);

  // --- summary sheet --------------------------------------------------------
  const summary = workbook.addWorksheet('الملخص', {
    views: [{ rightToLeft: true, showGridLines: false }],
  });
  summary.columns = [
    { key: 'a', width: 26 },
    { key: 'b', width: 20 },
    { key: 'c', width: 20 },
    { key: 'd', width: 18 },
    { key: 'e', width: 16 },
    { key: 'f', width: 14 },
  ];

  summary.addRow(['تقرير أداء إعلانات تيك توك']).font = { bold: true, size: 14 };
  summary.addRow([model.account.name]);
  summary.addRow([
    `الفترة ${model.range.from} إلى ${model.range.to} (${model.range.days} يوم) — مستوى ${levelLabel(model.level)}`,
  ]);
  summary.addRow([`المقارنة ${model.previousRange.from} إلى ${model.previousRange.to}`]);
  summary.addRow([`أُنشئ ${formatDateTime(model.generatedAt)} · العملة ${model.currency}`]);
  summary.addRow([]);

  const header = summary.addRow(['المؤشر', 'الفترة الحالية', 'الفترة السابقة', 'الفرق', 'النسبة', 'الحكم']);
  styleHeader(header);

  COMPARISON_ORDER.forEach((key, index) => {
    const entry = model.comparison.find((item) => item.key === key);
    if (!entry) return;
    const spec = metricSpec(key);
    const row = summary.addRow([
      spec.label,
      entry.current ?? '—',
      entry.previous ?? '—',
      entry.delta ?? '—',
      entry.deltaPct === null ? '—' : entry.deltaPct / 100,
      verdictLabel(entry),
    ]);
    if (entry.current !== null) valueCell(row.getCell(2), spec.kind, model.currency, spec.decimals);
    if (entry.previous !== null) valueCell(row.getCell(3), spec.kind, model.currency, spec.decimals);
    if (entry.delta !== null) valueCell(row.getCell(4), spec.kind, model.currency, spec.decimals);
    if (entry.deltaPct !== null) {
      row.getCell(5).numFmt = '+0.0%;-0.0%;0.0%';
      row.getCell(5).alignment = { horizontal: 'left' };
    }
    if (index % 2 === 1) row.eachCell((cell) => (cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: STRIPE } }));
  });

  // --- breakdown sheet ------------------------------------------------------
  const breakdown = workbook.addWorksheet('التفصيل', {
    views: [{ rightToLeft: true, state: 'frozen', ySplit: 1, showGridLines: false }],
  });
  const firstHeader =
    model.level === 'campaign' ? 'الحملة' : model.level === 'ad_group' ? 'المجموعة الإعلانية' : 'اليوم';
  breakdown.columns = [
    { key: 'name', width: 42 },
    ...BREAKDOWN_COLUMNS.map((key) => ({ key, width: 15 })),
    { key: 'share', width: 12 },
    { key: 'parent', width: 30 },
  ];
  const breakdownHeader = breakdown.addRow([
    firstHeader,
    ...BREAKDOWN_COLUMNS.map((key) => metricSpec(key).short),
    'الحصة من الإنفاق',
    'الحملة',
  ]);
  styleHeader(breakdownHeader);

  model.breakdown.forEach((row, index) => {
    const values: Array<string | number | null> = [
      row.source === 'ad_group' ? `${row.name} (من المجموعات)` : row.name,
    ];
    for (const key of BREAKDOWN_COLUMNS) {
      values.push(row.hasData ? readMetric(row.totals, key) : null);
    }
    values.push(row.hasData && model.totals.spend > 0 ? row.shareOfSpend : null);
    values.push(row.parentName ?? null);
    const added = breakdown.addRow(values);
    BREAKDOWN_COLUMNS.forEach((key, columnIndex) => {
      const spec = metricSpec(key);
      const cell = added.getCell(columnIndex + 2);
      if (row.hasData) valueCell(cell, spec.kind, model.currency, spec.decimals);
      else {
        cell.value = '—';
        cell.alignment = { horizontal: 'left' };
      }
    });
    const shareCell = added.getCell(BREAKDOWN_COLUMNS.length + 2);
    if (typeof shareCell.value === 'number') {
      shareCell.numFmt = '0.0%';
      shareCell.alignment = { horizontal: 'left' };
    } else {
      shareCell.value = '—';
    }
    if (index % 2 === 1) added.eachCell((cell) => (cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: STRIPE } }));
  });

  // --- daily sheet ----------------------------------------------------------
  const daily = workbook.addWorksheet('يومي', {
    views: [{ rightToLeft: true, state: 'frozen', ySplit: 1, showGridLines: false }],
  });
  daily.columns = [
    { key: 'day', width: 14 },
    ...COMPARISON_ORDER.map((key) => ({ key, width: 15 })),
  ];
  const dailyHeader = daily.addRow(['اليوم', ...COMPARISON_ORDER.map((key) => metricSpec(key).short)]);
  styleHeader(dailyHeader);
  model.trend.forEach((point, index) => {
    const added = daily.addRow([point.day, ...COMPARISON_ORDER.map((key) => readMetric(point, key))]);
    COMPARISON_ORDER.forEach((key, columnIndex) => {
      const spec = metricSpec(key);
      valueCell(added.getCell(columnIndex + 2), spec.kind, model.currency, spec.decimals);
    });
    if (index % 2 === 1) added.eachCell((cell) => (cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: STRIPE } }));
  });

  // --- notes ----------------------------------------------------------------
  if (model.notes.length > 0) {
    summary.addRow([]);
    const noteHeader = summary.addRow(['ملاحظات']);
    styleHeader(noteHeader);
    for (const note of model.notes) summary.addRow([note.text]);
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}
