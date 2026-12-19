import { UpstreamError } from '@raqeem/shared';

export class TikTokApiError extends UpstreamError {
  readonly tiktokCode: number;
  readonly requestId?: string;

  constructor(tiktokCode: number, message: string, requestId?: string) {
    super(`TikTok API error ${tiktokCode}: ${message}`, { tiktokCode, requestId });
    this.name = 'TikTokApiError';
    this.tiktokCode = tiktokCode;
    this.requestId = requestId;
  }
}
