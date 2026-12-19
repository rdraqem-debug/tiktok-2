import { Inject, Injectable } from '@nestjs/common';
import { ReadOnlyViolationError, type Env } from '@raqeem/shared';
import { TikTokClient } from '@raqeem/tiktok';
import { APP_CONFIG } from '../common/tokens';

/**
 * Phase one: the only TikTok surface the API exposes is reads. If a caller asks
 * for anything else, the answer is a typed refusal rather than a silent no-op.
 */
@Injectable()
export class TikTokService {
  readonly client: TikTokClient;

  constructor(@Inject(APP_CONFIG) config: Env) {
    this.client = new TikTokClient({
      accessToken: () => {
        if (!config.TIKTOK_ACCESS_TOKEN) {
          throw new ReadOnlyViolationError(
            'TIKTOK_ACCESS_TOKEN is not configured; phase one cannot read from TikTok without it',
          );
        }
        return Promise.resolve(config.TIKTOK_ACCESS_TOKEN);
      },
      baseUrl: config.TIKTOK_API_BASE_URL,
      timeoutMs: config.TIKTOK_REQUEST_TIMEOUT_MS,
    });
  }
}
