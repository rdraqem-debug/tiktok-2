import { handleIntake } from '../lead/handler'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** Any of the five documented events, from the rest of this system. */
export async function POST(request: Request) {
  return handleIntake(request)
}
