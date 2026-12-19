import type { CrmConfig } from './types'

function positiveInt(value: string | undefined, fallback: number, max: number): number {
  const n = Number(value)
  if (!Number.isFinite(n) || n < 1) return fallback
  return Math.min(Math.floor(n), max)
}

/** Which settings are missing, for the page to show instead of a vague "not connected". */
export function crmConfigProblems(env: NodeJS.ProcessEnv = process.env): string[] {
  const problems: string[] = []
  if (!env.CRM_BASE_URL) problems.push('CRM_BASE_URL غير مضبوط')
  if (!env.CRM_SERVICE_TOKEN) problems.push('CRM_SERVICE_TOKEN غير مضبوط')
  if (!env.CRM_HMAC_SECRET) problems.push('CRM_HMAC_SECRET غير مضبوط')
  else if ((env.CRM_HMAC_SECRET || '').length < 32) problems.push('CRM_HMAC_SECRET أقصر من 32 حرفاً')
  return problems
}

export function loadCrmConfig(env: NodeJS.ProcessEnv = process.env): CrmConfig | null {
  if (crmConfigProblems(env).length) return null
  return {
    baseUrl: (env.CRM_BASE_URL || '').replace(/\/+$/, ''),
    serviceToken: env.CRM_SERVICE_TOKEN || '',
    hmacSecret: env.CRM_HMAC_SECRET || '',
    batchSize: positiveInt(env.CRM_BATCH_SIZE, 20, 50),
    maxAttempts: positiveInt(env.CRM_MAX_ATTEMPTS, 6, 20),
  }
}
