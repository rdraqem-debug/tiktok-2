export type Direction = 'inbound' | 'outbound';

/** Message states we keep. `received` is an inbound message that arrived. */
export type MessageStatus = 'received' | 'queued' | 'sent' | 'delivered' | 'read' | 'failed';

export interface GraphError {
  code: number | null;
  subcode: number | null;
  title: string | null;
  message: string;
  /** What the person reading the settings page needs to do about it. */
  arabic: string;
}

export interface SendResult {
  ok: boolean;
  providerMessageId: string | null;
  error: GraphError | null;
  raw: unknown;
}

/**
 * The click-to-WhatsApp referral Meta attaches to the first message of a
 * conversation that started from an ad. `ctwa_clid` is the click id that ties
 * the conversation to the ad that produced it.
 */
export interface Referral {
  source_url?: string;
  source_id?: string;
  source_type?: string;
  source_type_raw?: string;
  headline?: string;
  body?: string;
  media_type?: string;
  image_url?: string;
  video_url?: string;
  ctwa_clid?: string;
  /** Meta also nests the click id here in some versions of the payload. */
  welcome_message?: unknown;
  [key: string]: unknown;
}

export interface NormalizedInboundMessage {
  providerMessageId: string;
  phoneNumberId: string | null;
  waId: string;
  contactName: string | null;
  type: string;
  text: string;
  mediaId: string | null;
  mediaMimeType: string | null;
  mediaFilename: string | null;
  mediaCaption: string | null;
  replyToProviderId: string | null;
  referral: Referral | null;
  timestamp: Date;
  raw: Record<string, unknown>;
}

export interface NormalizedStatus {
  providerMessageId: string;
  phoneNumberId: string | null;
  status: string;
  errorCode: number | null;
  errorTitle: string | null;
  errorMessage: string | null;
  timestamp: Date;
  raw: Record<string, unknown>;
}

export interface ParsedWebhook {
  phoneNumberId: string | null;
  messages: NormalizedInboundMessage[];
  statuses: NormalizedStatus[];
}
