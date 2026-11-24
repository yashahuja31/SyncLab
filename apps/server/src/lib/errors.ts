export type ErrorDetail = { path: string; message: string };

/** An error that maps directly to an HTTP response with a stable machine-readable code. */
export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    readonly details?: ErrorDetail[],
    readonly headers?: Record<string, string>,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const unauthorized = (message = 'Sign in to continue.', code = 'unauthorized') =>
  new AppError(401, code, message);

export const forbidden = (message = 'You do not have permission to do that.', code = 'forbidden') =>
  new AppError(403, code, message);

export const notFound = (message = 'Not found.', code = 'not_found') =>
  new AppError(404, code, message);

export const conflict = (message: string, code = 'conflict') => new AppError(409, code, message);

export const badRequest = (message: string, code = 'bad_request', details?: ErrorDetail[]) =>
  new AppError(400, code, message, details);

export const tooManyRequests = (message: string, retryAfterSec: number, code = 'rate_limited') =>
  new AppError(429, code, message, undefined, {
    'retry-after': String(Math.max(1, Math.ceil(retryAfterSec))),
  });
