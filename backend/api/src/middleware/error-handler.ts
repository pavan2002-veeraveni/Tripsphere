import { NextFunction, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';
import { AppError } from '../common/errors';
import { sendError } from '../common/response';
import { logger } from '../config/logger';

export function notFoundHandler(req: Request, res: Response): Response {
  return sendError(res, 404, 'ROUTE_NOT_FOUND', `Route ${req.method} ${req.originalUrl} not found`);
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): Response {
  const requestId = res.locals.requestId;

  if (err instanceof AppError) {
    if (err.statusCode >= 500) {
      logger.error({ err, requestId, path: req.originalUrl }, err.message);
    } else {
      logger.warn({ code: err.code, statusCode: err.statusCode, requestId, path: req.originalUrl }, err.message);
    }
    return sendError(res, err.statusCode, err.code, err.message, err.details);
  }

  if (err instanceof ZodError) {
    return sendError(
      res,
      400,
      'VALIDATION_ERROR',
      'Request validation failed',
      err.errors.map((e) => ({ path: e.path.join('.'), message: e.message }))
    );
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      return sendError(res, 409, 'UNIQUE_CONSTRAINT_VIOLATION', 'A record with these values already exists', {
        target: err.meta?.target,
      });
    }
    if (err.code === 'P2003') {
      return sendError(res, 400, 'FOREIGN_KEY_VIOLATION', 'Referenced resource does not exist');
    }
    if (err.code === 'P2025') {
      return sendError(res, 404, 'RECORD_NOT_FOUND', 'Requested record was not found');
    }
  }

  logger.error({ err, requestId, path: req.originalUrl }, 'Unhandled internal error');
  return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'An unexpected internal error occurred');
}
