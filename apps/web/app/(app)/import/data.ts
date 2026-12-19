import { cookies } from 'next/headers';
import { ACCOUNT_ID } from './shared';

export { ACCOUNT_ID };

const INTERNAL = process.env.API_INTERNAL_URL ?? 'http://localhost:3000';

export interface BatchView {
  id: string;
  filename: string;
  source: string;
  rowsTotal: number;
  rowsImported: number;
  rowsRejected: number;
  campaignsTouched: number;
  /** Which level the file was written at: a campaign export or an ad-group one. */
  grain: string;
  adGroupsTouched: number;
  currency: string | null;
  status: string;
  createdBy: string;
  createdAt: string;
  rejected: Array<{ line: number; reason: string }>;
}

export async function loadImports(): Promise<BatchView[]> {
  try {
    const cookieHeader = (await cookies()).toString();
    const response = await fetch(`${INTERNAL}/accounts/${ACCOUNT_ID}/import/history`, {
      headers: { cookie: cookieHeader, accept: 'application/json' },
      cache: 'no-store',
    });
    if (!response.ok) return [];
    return (await response.json()) as BatchView[];
  } catch {
    return [];
  }
}
