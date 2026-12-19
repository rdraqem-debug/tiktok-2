import type { AcquisitionFigures } from '@/lib/types';

/**
 * Cost per lead and cost per booking, or the reason there is no figure.
 *
 * A null is never rendered as zero: when nobody reported spend, or nothing was
 * attributed yet, the cell says "غير متاح" and carries the reason on hover, so
 * a missing measurement cannot be read as a real zero.
 */
export function CostCell({ value, note }: { value: number | null | undefined; note: string | null | undefined }) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return <>{value.toLocaleString('en-US', { maximumFractionDigits: 2 })}</>;
  }
  return (
    <span className="text-[11px] text-[color:var(--color-warn)]" title={note ?? 'الرقم غير قابل للحساب بعد'}>
      غير متاح
    </span>
  );
}

export const ACQUISITION_HEADERS = ['ليدز', 'تكلفة الليد', 'حجوزات', 'تكلفة الحجز'] as const;

export function AcquisitionHeaders() {
  return (
    <>
      {ACQUISITION_HEADERS.map((label) => (
        <th key={label} className="px-4 py-2 font-medium">
          {label}
        </th>
      ))}
    </>
  );
}

export function AcquisitionCells({ figures }: { figures?: AcquisitionFigures | null }) {
  if (!figures) {
    return (
      <>
        <td className="tabular px-4 py-2 text-[color:var(--color-muted)]">—</td>
        <td className="tabular px-4 py-2 text-[color:var(--color-muted)]">—</td>
        <td className="tabular px-4 py-2 text-[color:var(--color-muted)]">—</td>
        <td className="tabular px-4 py-2 text-[color:var(--color-muted)]">—</td>
      </>
    );
  }
  return (
    <>
      <td className="tabular px-4 py-2">{figures.leads.toLocaleString()}</td>
      <td className="tabular px-4 py-2">
        <CostCell value={figures.costPerLead} note={figures.costPerLeadNote} />
      </td>
      <td className="tabular px-4 py-2">{figures.bookings.toLocaleString()}</td>
      <td className="tabular px-4 py-2">
        <CostCell value={figures.costPerBooking} note={figures.costPerBookingNote} />
      </td>
    </>
  );
}

/** The one-line explanation of what these columns count. */
export function AcquisitionLegend() {
  return (
    <p className="mt-2 text-[11px] text-[color:var(--color-muted)]">
      الليد = عميل مختلف وصل من الحملة (آخر لمسة) داخل الفترة. الحجز = حجز مؤكد وغير مؤرشف لحظة إنشائه. التكلفة تُقسم على
      الإنفاق المسجّل فعليًا؛ وإذا لم يُسجَّل إنفاق أو لم يوجد ليد أو حجز تظهر «غير متاح» مع السبب، ولا تظهر صفرًا.
    </p>
  );
}
