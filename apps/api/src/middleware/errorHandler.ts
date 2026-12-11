import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../common/errors.js';
import { logger } from '../common/logger.js';

export function notFoundHandler(req: Request, res: Response): void {
  const requestId = req.requestId ?? 'unknown';
  res.status(404).json({
    meta: {
      request_id: requestId,
      timestamp: new Date().toISOString(),
    },
    error: {
      code: 'ROUTE_NOT_FOUND',
      message: `No endpoint matches ${req.method} ${req.path}`,
    },
  });
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const requestId = req.requestId ?? 'unknown';
  const timestamp = new Date().toISOString();

  if (err instanceof ZodError) {
    res.status(400).json({
      meta: { request_id: requestId, timestamp },
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid request parameters.',
        details: err.issues.map((i) => ({
          field: i.path.join('.'),
          issue: i.message,
        })),
      },
    });
    return;
  }

  if (err instanceof AppError) {
    if (err.statusCode >= 500) {
      logger.error({ err, requestId, path: req.path }, err.message);
    } else {
      logger.warn({ code: err.code, requestId, path: req.path }, err.message);
    }
    res.status(err.statusCode).json({
      meta: { request_id: requestId, timestamp },
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
    });
    return;
  }

  if (err && typeof err === 'object') {
    const httpErr = err as { status?: number; statusCode?: number; type?: string };
    if (httpErr.status === 413 || httpErr.statusCode === 413 || httpErr.type === 'entity.too.large') {
      res.status(413).json({
        meta: { request_id: requestId, timestamp },
        error: {
          code: 'PAYLOAD_TOO_LARGE',
          message: 'Request payload exceeds the allowed size limit.',
        },
      });
      return;
    }
    if (err instanceof SyntaxError && (httpErr.status === 400 || httpErr.type === 'entity.parse.failed')) {
      res.status(400).json({
        meta: { request_id: requestId, timestamp },
        error: {
          code: 'INVALID_JSON',
          message: 'Malformed JSON request body.',
        },
      });
      return;
    }
  }

  logger.error({ err, requestId, path: req.path }, 'Unhandled server error');
  res.status(500).json({
    meta: { request_id: requestId, timestamp },
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected internal error occurred.',
    },
  });
}
