import { existsSync } from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import { BREAKDOWN_COLUMNS, COMPARISON_ORDER, metricSpec, readMetric } from '../metrics';
import { verdictLabel } from '../compare';
import { currencySymbol, formatDateTime, formatNumber, formatPercent } from '../format';
import { levelLabel } from '../aggregate';
import type { MetricKind, ReportModel } from '../types';
import { visualRuns } from './rtl';

const FONT_FILES = ['NotoNaskhArabic.ttf'];

function fontPath(): string {
  const candidates = [
    path.join(__dirname, '..', '..', 'assets'),
    path.join(process.cwd(), 'packages', 'reporting', 'assets'),
    path.join(process.cwd(), '..', '..', 'packages', 'reporting', 'assets'),
  ];
  for (const directory of candidates) {
    const candidate = path.join(directory, FONT_FILES[0]!);
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(`Arabic font not found. Looked in: ${candidates.join(', ')}`);
}

const INK = '#101820';
const MUTED = '#5b6b80';
const LINE = '#d7dee8';
const SURFACE = '#f3f6fa';
const ACCENT = '#0f766e';

interface TextStyle {
  size?: number;
  color?: string;
  bold?: boolean;
}

/** Right-aligned, direction-aware text on a PDF page. */
class Painter {
  constructor(private readonly doc: PDFKit.PDFDocument) {}

  private apply(style: TextStyle): void {
    this.doc.font('ar').fontSize(style.size ?? 9);
  }

  width(text: string, style: TextStyle = {}): number {
    this.apply(style);
    return this.doc.widthOfString(text);
  }

  private paint(text: string, x: number, y: number, style: TextStyle): void {
    this.doc.fillColor(style.color ?? INK);
    this.doc.text(text, x, y, { lineBreak: false });
    if (style.bold) {
      // The bundled family has one weight; a second pass 0.25pt to the side
      // reads as bold at table sizes without shipping a second font file.
      this.doc.text(text, x - 0.25, y, { lineBreak: false });
    }
  }

  /**
   * Paints `text` so that its right edge sits at `xRight`.
   *
   * Words are grouped by direction. An Arabic group is painted word by word,
   * because a space inside an Arabic run does not survive PDFKit's layout; a
   * Latin group is painted in one piece, because PDFKit already orders a
   * left-to-right phrase correctly and splitting it would reverse the words.
   */
  draw(text: string, xRight: number, y: number, style: TextStyle = {}): void {
    const words = visualRuns(text);
    this.apply(style);
    // A measured space comes back as zero from PDFKit's shaping, so the gap is
    // taken from the font size instead: 0.26em is Noto Naskh's word space.
    const space = (style.size ?? 9) * 0.26;
    let cursor = xRight;
    let index = 0;
    while (index < words.length) {
      const rtl = words[index]!.rtl;
      const group: typeof words = [];
      while (index < words.length && words[index]!.rtl === rtl) {
        group.push(words[index]!);
        index += 1;
      }
      if (rtl) {
        for (const word of group) {
          if (word.spaceBefore) cursor -= space;
          const width = this.doc.widthOfString(word.text);
          this.paint(word.text, cursor - width, y, style);
          cursor -= width;
        }
        continue;
      }
      if (group[0]!.spaceBefore) cursor -= space;
      const phrase = group.map((word, position) => (position > 0 && word.spaceBefore ? ' ' : '') + word.text).join('');
      const width = this.doc.widthOfString(phrase);
      this.paint(phrase, cursor - width, y, style);
      cursor -= width;
    }
  }

  /** Same as draw, but shortens the text so it fits inside `maxWidth`. */
  fit(text: string, xRight: number, y: number, maxWidth: number, style: TextStyle = {}): void {
    let candidate = text;
    if (this.width(candidate, style) <= maxWidth) {
      this.draw(candidate, xRight, y, style);
      return;
    }
    while (candidate.length > 1 && this.width(`${candidate}…`, style) > maxWidth) {
      candidate = candidate.slice(0, -1);
    }
    this.draw(`${candidate}…`, xRight, y, style);
  }
}

function printValue(value: number | null, kind: MetricKind, currency: string, decimals: number): string {
  if (value === null) return '—';
  if (kind === 'money') {
    const symbol = currencySymbol(currency);
    return symbol ? `${formatNumber(value, decimals)} ${symbol}` : formatNumber(value, decimals);
  }
  if (kind === 'percent') return formatPercent(value, decimals);
  return formatNumber(value, decimals);
}

export async function buildReportPdf(model: ReportModel): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    layout: 'landscape',
    margin: 26,
    bufferPages: true,
    info: { Title: `تقرير أداء — ${model.account.name}`, Author: 'رقيم' },
  });
  doc.registerFont('ar', fontPath());

  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const finished = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const painter = new Painter(doc);
  const left = doc.page.margins.left;
  const right = doc.page.width - doc.page.margins.right;
  const contentWidth = right - left;

  // --- header ---------------------------------------------------------------
  let y = doc.page.margins.top;
  painter.draw('تقرير أداء إعلانات تيك توك', right, y, { size: 17, bold: true });
  y += 24;
  painter.draw(`${model.account.name} · مستوى ${levelLabel(model.level)} · ${model.currency}`, right, y, {
    size: 10,
    color: MUTED,
  });
  y += 16;
  painter.draw(`الفترة ${model.range.from} إلى ${model.range.to} (${model.range.days} يوم)`, right, y, {
    size: 9,
    color: MUTED,
  });
  y += 13;
  painter.draw(
    `المقارنة ${model.previousRange.from} إلى ${model.previousRange.to} · أُنشئ ${formatDateTime(model.generatedAt)}`,
    right,
    y,
    { size: 9, color: MUTED },
  );
  y += 20;

  doc.moveTo(left, y).lineTo(right, y).lineWidth(0.8).strokeColor(LINE).stroke();
  y += 14;

  // --- totals ---------------------------------------------------------------
  const totalSpecs = ['spend', 'impressions', 'clicks', 'ctr', 'cpc', 'cost_per_conversion'] as const;
  const boxGap = 8;
  const boxWidth = (contentWidth - boxGap * (totalSpecs.length - 1)) / totalSpecs.length;
  const boxHeight = 46;
  let boxX = right - boxWidth;
  for (const key of totalSpecs) {
    const spec = metricSpec(key);
    const value = readMetric(model.totals, key);
    doc.roundedRect(boxX, y, boxWidth, boxHeight, 6).fillColor(SURFACE).fill();
    painter.draw(spec.label, boxX + boxWidth - 8, y + 8, { size: 8, color: MUTED });
    painter.draw(printValue(value, spec.kind, model.currency, spec.decimals), boxX + boxWidth - 8, y + 24, {
      size: 13,
      bold: true,
    });
    boxX -= boxWidth + boxGap;
  }
  y += boxHeight + 18;

  // --- comparison -----------------------------------------------------------
  painter.draw('مقارنة بالفترة السابقة', right, y, { size: 12, bold: true });
  y += 18;

  const comparisonColumns = [
    { label: 'المؤشر', width: 150 },
    { label: 'الفترة الحالية', width: 110 },
    { label: 'الفترة السابقة', width: 110 },
    { label: 'الفرق', width: 100 },
    { label: 'النسبة', width: 80 },
    { label: 'الحكم', width: 70 },
  ];
  const drawHeader = (columns: Array<{ label: string; width: number }>, top: number): void => {
    doc.rect(left, top, contentWidth, 18).fillColor(SURFACE).fill();
    let x = right;
    for (const column of columns) {
      painter.fit(column.label, x - 6, top + 5, column.width - 12, { size: 8, color: MUTED, bold: true });
      x -= column.width;
    }
  };

  drawHeader(comparisonColumns, y);
  y += 18;

  for (const entry of model.comparison) {
    if (y > doc.page.height - doc.page.margins.bottom - 40) {
      doc.addPage();
      y = doc.page.margins.top;
      drawHeader(comparisonColumns, y);
      y += 18;
    }
    const spec = metricSpec(entry.key);
    const current = printValue(entry.current, spec.kind, model.currency, spec.decimals);
    const previous = printValue(entry.previous, spec.kind, model.currency, spec.decimals);
    const delta =
      entry.delta === null
        ? '—'
        : printValue(Math.abs(entry.delta), spec.kind, model.currency, spec.decimals);
    const deltaText = entry.delta === null ? '—' : `${entry.delta > 0 ? '+' : entry.delta < 0 ? '−' : ''}${delta}`;
    const pctText =
      entry.deltaPct === null ? '—' : `${entry.deltaPct > 0 ? '+' : ''}${formatNumber(entry.deltaPct, 1)}%`;
    const judgement = verdictLabel(entry);
    const judgementColor =
      entry.judgeable && entry.better === 'better'
        ? '#0f766e'
        : entry.judgeable && entry.better === 'worse'
          ? '#b42318'
          : MUTED;

    let x = right;
    painter.fit(entry.label, x - 6, y + 5, comparisonColumns[0]!.width - 12, { size: 9 });
    x -= comparisonColumns[0]!.width;
    painter.draw(current, x - 6, y + 5, { size: 9 });
    x -= comparisonColumns[1]!.width;
    painter.draw(previous, x - 6, y + 5, { size: 9, color: MUTED });
    x -= comparisonColumns[2]!.width;
    painter.draw(deltaText, x - 6, y + 5, { size: 9 });
    x -= comparisonColumns[3]!.width;
    painter.draw(pctText, x - 6, y + 5, { size: 9 });
    x -= comparisonColumns[4]!.width;
    painter.fit(judgement, x - 6, y + 5, comparisonColumns[5]!.width - 12, {
      size: 9,
      color: judgementColor,
    });

    y += 16;
    doc.moveTo(left, y).lineTo(right, y).lineWidth(0.4).strokeColor(LINE).stroke();
  }

  y += 16;

  // --- breakdown ------------------------------------------------------------
  const firstColumnLabel = model.level === 'campaign' ? 'الحملة' : model.level === 'ad_group' ? 'المجموعة الإعلانية' : 'اليوم';
  const breakdownColumns: Array<{ label: string; width: number }> = [
    { label: firstColumnLabel, width: 200 },
    ...BREAKDOWN_COLUMNS.map((key) => ({ label: metricSpec(key).short, width: 62 })),
    { label: 'الحصة', width: 54 },
  ];
  const breakdownWidth = breakdownColumns.reduce((sum, column) => sum + column.width, 0);
  const scale = Math.min(1, contentWidth / breakdownWidth);
  const columns = breakdownColumns.map((column) => ({ ...column, width: column.width * scale }));

  const startBreakdown = (): void => {
    if (y > doc.page.height - doc.page.margins.bottom - 80) {
      doc.addPage();
      y = doc.page.margins.top;
    }
    painter.draw(`التفصيل حسب ${firstColumnLabel}`, right, y, { size: 12, bold: true });
    y += 18;
    drawHeader(columns, y);
    y += 18;
  };

  startBreakdown();

  for (const row of model.breakdown) {
    if (y > doc.page.height - doc.page.margins.bottom - 24) {
      doc.addPage();
      y = doc.page.margins.top;
      drawHeader(columns, y);
      y += 18;
    }
    let x = right;
    // A campaign row answered by its groups is not the campaign's own total, and
    // the file must not read as if it were.
    const label = row.source === 'ad_group' ? `${row.name} (من المجموعات)` : row.name;
    painter.fit(label, x - 6, y + 5, columns[0]!.width - 12, { size: 9 });
    x -= columns[0]!.width;
    for (const key of BREAKDOWN_COLUMNS) {
      const spec = metricSpec(key);
      const value = row.hasData ? readMetric(row.totals, key) : null;
      painter.draw(printValue(value, spec.kind, model.currency, spec.decimals), x - 6, y + 5, { size: 9 });
      x -= columns[1]!.width;
    }
    const share = row.hasData && model.totals.spend > 0 ? formatPercent(row.shareOfSpend * 100, 1) : '—';
    painter.draw(share, x - 6, y + 5, { size: 9, color: MUTED });
    y += 16;
    doc.moveTo(left, y).lineTo(right, y).lineWidth(0.4).strokeColor(LINE).stroke();
  }

  // --- notes ----------------------------------------------------------------
  if (model.notes.length > 0) {
    y += 14;
    if (y > doc.page.height - doc.page.margins.bottom - 24) {
      doc.addPage();
      y = doc.page.margins.top;
    }
    for (const note of model.notes) {
      painter.fit(note.text, right, y, contentWidth, {
        size: 8,
        color: note.kind === 'warning' ? '#b45309' : MUTED,
      });
      y += 12;
    }
  }

  // --- footer ---------------------------------------------------------------
  const range = doc.bufferedPageRange();
  for (let index = range.start; index < range.start + range.count; index += 1) {
    doc.switchToPage(index);
    const footerY = doc.page.height - doc.page.margins.bottom + 6;
    painter.draw(
      `رقيم — منصة تشغيل إعلانات تيك توك · صفحة ${index + 1} من ${range.count}`,
      right,
      footerY,
      { size: 7, color: MUTED },
    );
  }

  doc.end();
  return finished;
}
