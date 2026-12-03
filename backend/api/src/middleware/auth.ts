import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { RoleCode } from '@prisma/client';
import { env } from '../config/env';
import { prisma } from '../config/database';
import { ForbiddenError, UnauthorizedError } from '../common/errors';

export interface AuthenticatedUser {
  id: string;
  email: string;
  roles: RoleCode[];
  sessionId?: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

export interface AccessTokenPayload {
  sub: string;
  email: string;
  roles: RoleCode[];
  sessionId?: string;
  type: 'access';
}

export function authenticate(req: Request, _res: Response, next: NextFunction): void {
  try {
    const authHeader = req.header('authorization');
    const cookieToken = req.cookies?.ts_access_token as string | undefined;
    const token =
      authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : cookieToken;

    if (!token) {
      throw new UnauthorizedError('Missing authentication token');
    }

    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessTokenPayload;
    if (!decoded || decoded.type !== 'access' || !decoded.sub) {
      throw new UnauthorizedError('Invalid access token');
    }

    req.user = {
      id: decoded.sub,
      email: decoded.email,
      roles: decoded.roles,
      sessionId: decoded.sessionId,
    };
    next();
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      next(err);
      return;
    }
    next(new UnauthorizedError('Invalid or expired access token'));
  }
}

export function optionalAuthenticate(req: Request, _res: Response, next: NextFunction): void {
  const authHeader = req.header('authorization');
  const cookieToken = req.cookies?.ts_access_token as string | undefined;
  const token =
    authHeader && authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : cookieToken;
  if (!token) {
    next();
    return;
  }
  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessTokenPayload;
    if (decoded?.type === 'access' && decoded.sub) {
      req.user = {
        id: decoded.sub,
        email: decoded.email,
        roles: decoded.roles,
        sessionId: decoded.sessionId,
      };
    }
  } catch {
    // Ignore invalid optional tokens
  }
  next();
}

export function requireRoles(...allowedRoles: RoleCode[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new UnauthorizedError('Authentication required'));
      return;
    }
    const hasRole = req.user.roles.some((r) => allowedRoles.includes(r));
    if (!hasRole) {
      next(new ForbiddenError(`Requires one of roles: ${allowedRoles.join(', ')}`));
      return;
    }
    next();
  };
}

/**
 * Verifies that a PROPERTY_MANAGER has staff membership on the target property
 * (PLATFORM_ADMIN bypasses staff check).
 */
export async function assertPropertyAccess(
  user: AuthenticatedUser,
  propertyId: string
): Promise<void> {
  if (user.roles.includes(RoleCode.PLATFORM_ADMIN)) return;

  if (!user.roles.includes(RoleCode.PROPERTY_MANAGER)) {
    throw new ForbiddenError('Property management permissions required');
  }

  const staff = await prisma.propertyStaff.findUnique({
    where: { propertyId_userId: { propertyId, userId: user.id } },
  });

  if (!staff) {
    throw new ForbiddenError('You are not assigned to manage this property');
  }
}
