import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { isAppError } from '@raqeem/shared';
import type { FastifyReply } from 'fastify';

interface ErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
    requestId?: string;
  };
}

/** One place turns our error taxonomy into HTTP responses. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const reply = context.getResponse<FastifyReply>();
    const request = context.getRequest<{ id?: string; url?: string }>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let body: ErrorBody = {
      error: { code: 'internal_error', message: 'Unexpected error', requestId: request.id },
    };

    if (isAppError(exception)) {
      status = exception.status;
      body = {
        error: {
          code: exception.code,
          message: exception.message,
          details: exception.details,
          requestId: request.id,
        },
      };
    } else if ((exception as { statusCode?: number } | null)?.statusCode === HttpStatus.PAYLOAD_TOO_LARGE) {
      // A body cut by the size limiter, before any route ran. Answered plainly
      // so the caller sees 413 rather than an internal error.
      status = HttpStatus.PAYLOAD_TOO_LARGE;
      body = {
        error: { code: 'payload_too_large', message: 'الطلب أكبر من الحد المسموح', requestId: request.id },
      };
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const response = exception.getResponse();
      const message =
        typeof response === 'string'
          ? response
          : ((response as { message?: string | string[] }).message ?? exception.message);
      body = {
        error: {
          code: status === 404 ? 'not_found' : 'validation_failed',
          message: Array.isArray(message) ? message.join('; ') : message,
          requestId: request.id,
        },
      };
    } else {
      this.logger.error(
        { err: exception instanceof Error ? exception.message : String(exception), url: request.url },
        'unhandled error',
      );
    }

    void reply.status(status).send(body);
  }
}
