/**
 * One error taxonomy for the whole platform. The API maps these to HTTP status
 * codes in a single exception filter; the worker maps them to retry or fail.
 */
export type AppErrorCode =
  | 'validation_failed'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'rate_limited'
  | 'upstream_error'
  | 'read_only_violation'
  | 'approval_required'
  | 'internal_error';

export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly status: number;
  readonly details?: unknown;

  constructor(code: AppErrorCode, status: number, message: string, details?: unknown) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export class ValidationError extends AppError {
  constructor(message: string, details?: unknown) {
    super('validation_failed', 400, message, details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Authentication required') {
    super('unauthorized', 401, message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'Not allowed', details?: unknown) {
    super('forbidden', 403, message, details);
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Not found') {
    super('not_found', 404, message);
  }
}

export class ConflictError extends AppError {
  constructor(message: string, details?: unknown) {
    super('conflict', 409, message, details);
  }
}

export class RateLimitedError extends AppError {
  constructor(message = 'Rate limit exceeded', details?: unknown) {
    super('rate_limited', 429, message, details);
  }
}

export class UpstreamError extends AppError {
  constructor(message: string, details?: unknown) {
    super('upstream_error', 502, message, details);
  }
}

/**
 * Phase one guarantee: nothing writes to a TikTok ad account. Any code path that
 * tries to perform a write without an approved change request lands here.
 */
export class ReadOnlyViolationError extends AppError {
  constructor(message = 'Phase one is read-only: no writes to TikTok are permitted') {
    super('read_only_violation', 403, message);
  }
}

export class ApprovalRequiredError extends AppError {
  constructor(message = 'This action needs an approved change request', details?: unknown) {
    super('approval_required', 409, message, details);
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}
