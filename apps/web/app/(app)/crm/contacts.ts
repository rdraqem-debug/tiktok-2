import { cookies } from 'next/headers'
import { activeAccount } from '@/lib/api'

/**
 * The CRM rows, through the API — never straight from the database.
 *
 * The API is where the permission lives: `account.read` gets the rows, and the
 * phone numbers come back masked unless the caller also holds `crm.pii.read`.
 * Both the overview block and /crm read through this one function, so neither
 * can bypass the gate.
 */
export interface CrmContact {
  id: string
  name: string
  phone: string
  stage: string
  source: string
  serviceType: string | null
  createdAt: string
}

export interface CrmStageCount {
  stage: string
  count: number
}

export interface CrmRead {
  configured: boolean
  error: string | null
  total: number
  last7: number
  stages: CrmStageCount[]
  newest: CrmContact[]
  readAt: string
  phonesMasked: boolean
}

const INTERNAL = process.env.API_INTERNAL_URL ?? 'http://localhost:3000'

export async function readCrmContacts(account?: string): Promise<CrmRead> {
  const accountId = account ?? (await activeAccount()).id;
  const readAt = new Date().toISOString()
  const empty: CrmRead = {
    configured: false,
    error: null,
    total: 0,
    last7: 0,
    stages: [],
    newest: [],
    readAt,
    phonesMasked: true,
  }

  try {
    const cookieHeader = (await cookies()).toString()
    const response = await fetch(`${INTERNAL}/accounts/${accountId}/crm/contacts`, {
      headers: { cookie: cookieHeader, accept: 'application/json' },
      cache: 'no-store',
    })
    if (!response.ok) {
      return {
        ...empty,
        error:
          response.status === 401 || response.status === 403
            ? 'الجلسة لا تسمح بقراءة الـCRM'
            : `HTTP ${response.status}`,
      }
    }
    const body = (await response.json()) as Partial<CrmRead>
    return {
      ...empty,
      ...body,
      readAt: body.readAt ?? readAt,
      phonesMasked: body.phonesMasked ?? true,
    }
  } catch (error) {
    return {
      ...empty,
      error: error instanceof Error ? error.message : 'تعذّرت قراءة قاعدة الـCRM',
    }
  }
}
