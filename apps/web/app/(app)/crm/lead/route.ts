import { handleIntake } from './handler'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** A lead captured by this system: recorded here, then delivered to the CRM. */
export async function POST(request: Request) {
  return handleIntake(request)
}
