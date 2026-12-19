export type CrmEventType =
  | 'lead.created'
  | 'lead.updated'
  | 'conversation.started'
  | 'message.received'
  | 'booking.created'

export const CRM_EVENT_TYPES: CrmEventType[] = [
  'lead.created',
  'lead.updated',
  'conversation.started',
  'message.received',
  'booking.created',
]

/** What the CRM answers for one event. `refId` is the row it created there. */
export interface CrmEventResult {
  eventId: string
  status: 'processed' | 'duplicate' | 'failed' | 'rejected'
  refType?: string | null
  refId?: string | null
  error?: string
}

export interface CrmDeliveryResult {
  ok: boolean
  statusCode: number | null
  results: CrmEventResult[]
  error?: string
}

export type DeliveryState = 'pending' | 'delivering' | 'delivered' | 'dead'

export interface CrmConfig {
  baseUrl: string
  serviceToken: string
  hmacSecret: string
  /** Events per HTTP request; the CRM refuses more than 50. */
  batchSize: number
  /** Attempts before an event is parked in the dead-letter state. */
  maxAttempts: number
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>
