import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { Logger } from '@raqeem/shared';
import { LOGGER } from '../common/tokens';
import { JourneysService } from './journeys.service';

/**
 * The interval that keeps journeys moving inside the API process.
 *
 * It is deliberately cheap when there is nothing to do: one indexed query for
 * accounts with an active journey, and if there are none the tick ends there.
 * The work is behind an advisory lock inside the service, so running the API on
 * more than one instance cannot double-send. `JOURNEY_TICK_SECONDS` changes the
 * cadence and `JOURNEY_TICK_DISABLED=true` turns it off (the tick route still
 * works, for a scheduler outside the process).
 */
@Injectable()
export class JourneyScheduler implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(JourneysService) private readonly journeys: JourneysService,
  ) {}

  onModuleInit(): void {
    if (process.env.JOURNEY_TICK_DISABLED === 'true') {
      this.logger.info('journey interval disabled; the tick route still runs');
      return;
    }
    const seconds = Math.min(Math.max(Number(process.env.JOURNEY_TICK_SECONDS ?? 60), 15), 3600);
    this.timer = setInterval(() => {
      void this.journeys.tickAll().catch((error: unknown) => {
        this.logger.error({ err: error instanceof Error ? error.message : String(error) }, 'journey tick failed');
      });
    }, seconds * 1000);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
