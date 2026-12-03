import { NextFunction, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { ConflictError } from '../common/errors';
import { sha256 } from '../utils/crypto';

/**
 * Enforces idempotent execution when the client supplies an `Idempotency-Key` header.
 * Stores request hash and replays cached JSON response if the exact same request retries.
 */
export function idempotencyMiddleware(scopePrefix: string) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const key = req.header('idempotency-key')?.trim();
    if (!key) {
      next();
      return;
    }

    const userId = req.user?.id ?? 'anonymous';
    const scope = `${scopePrefix}:${userId}`;
    const requestHash = sha256(JSON.stringify({ path: req.originalUrl, body: req.body ?? {} }));

    try {
      const existing = await prisma.idempotencyKey.findUnique({
        where: { scope_key: { scope, key } },
      });

      if (existing) {
        if (existing.requestHash !== requestHash) {
          next(
            new ConflictError(
              'Idempotency-Key was reused with a different request payload',
              undefined,
              'IDEMPOTENCY_PAYLOAD_MISMATCH'
            )
          );
          return;
        }
        if (existing.statusCode && existing.responseBody) {
          res.setHeader('X-Idempotent-Replay', 'true');
          res.status(existing.statusCode).json(existing.responseBody);
          return;
        }
      } else {
        const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
        await prisma.idempotencyKey.create({
          data: {
            key,
            scope,
            requestHash,
            expiresAt,
          },
        });
      }

      const originalJson = res.json.bind(res);
      res.json = ((body: unknown) => {
        if (res.statusCode < 500) {
          prisma.idempotencyKey
            .update({
              where: { scope_key: { scope, key } },
              data: {
                statusCode: res.statusCode,
                responseBody: body as Prisma.InputJsonValue,
              },
            })
            .catch(() => {})
            .finally(() => {
              originalJson(body);
            });
          return res;
        }
        return originalJson(body);
      }) as Response['json'];

      next();
    } catch (err) {
      next(err);
    }
  };
}
