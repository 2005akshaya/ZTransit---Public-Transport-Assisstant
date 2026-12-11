export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export class ValidationError extends AppError {
  constructor(message: string, details?: unknown) {
    super(400, 'VALIDATION_ERROR', message, details);
  }
}

export class NotFoundError extends AppError {
  constructor(message: string, details?: unknown) {
    super(404, 'NOT_FOUND', message, details);
  }
}

export class RateLimitError extends AppError {
  constructor(message = 'Too many requests, please try again later.') {
    super(429, 'RATE_LIMIT_EXCEEDED', message);
  }
}

export class UpstreamError extends AppError {
  constructor(message: string, statusCode = 502, details?: unknown) {
    super(statusCode, 'UPSTREAM_ERROR', message, details);
  }
}

export class UpstreamTimeoutError extends AppError {
  constructor(provider: string, timeoutMs: number) {
    super(504, 'UPSTREAM_TIMEOUT', `${provider} did not respond within ${timeoutMs}ms.`);
  }
}
