import { CallHandler, ExecutionContext, Inject, Injectable, NestInterceptor } from '@nestjs/common';
import type { Logger } from '@raqeem/shared';
import { Observable, tap } from 'rxjs';
import { LOGGER } from './tokens';

/** One structured log line per request, with the fields an operator needs. */
@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  constructor(@Inject(LOGGER) private readonly logger: Logger) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<{ method: string; url: string; id: string }>();
    const startedAt = Date.now();
    return next.handle().pipe(
      tap({
        next: () => {
          this.logger.info(
            {
              method: request.method,
              url: request.url,
              requestId: request.id,
              durationMs: Date.now() - startedAt,
            },
            'request',
          );
        },
        error: (error: { code?: string; status?: number }) => {
          this.logger.warn(
            {
              method: request.method,
              url: request.url,
              requestId: request.id,
              durationMs: Date.now() - startedAt,
              code: error.code,
              status: error.status,
            },
            'request failed',
          );
        },
      }),
    );
  }
}
