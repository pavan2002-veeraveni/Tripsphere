import bcrypt from 'bcryptjs';
import jwt, { SignOptions } from 'jsonwebtoken';
import { RoleCode, UserStatus } from '@prisma/client';
import { v4 as uuidv4 } from 'uuid';
import { prisma } from '../../config/database';
import { env } from '../../config/env';
import { ConflictError, ForbiddenError, UnauthorizedError } from '../../common/errors';
import { randomToken, sha256 } from '../../utils/crypto';
import { recordAuditLog } from '../audit-logs/audit.service';

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
}

export interface AuthUserDTO {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  preferredCurrency: string;
  roles: RoleCode[];
  status: UserStatus;
}

function parseDurationMs(spec: string): number {
  const match = /^(\d+)([mhd])$/.exec(spec.trim());
  if (!match) return 7 * 24 * 60 * 60 * 1000;
  const val = Number(match[1]);
  const unit = match[2];
  if (unit === 'm') return val * 60 * 1000;
  if (unit === 'h') return val * 60 * 60 * 1000;
  return val * 24 * 60 * 60 * 1000;
}

function signAccessToken(user: AuthUserDTO, sessionId: string): string {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      roles: user.roles,
      sessionId,
      type: 'access',
    },
    env.JWT_ACCESS_SECRET,
    { expiresIn: env.JWT_ACCESS_EXPIRES_IN as SignOptions['expiresIn'] }
  );
}

async function createSessionAndTokens(
  user: AuthUserDTO,
  meta: { userAgent?: string; ipAddress?: string }
): Promise<AuthTokens> {
  const refreshExpiresAt = new Date(Date.now() + parseDurationMs(env.JWT_REFRESH_EXPIRES_IN));
  const rawRefresh = randomToken(48);
  const tokenHash = sha256(rawRefresh);
  const familyId = uuidv4();

  const session = await prisma.session.create({
    data: {
      userId: user.id,
      userAgent: meta.userAgent?.slice(0, 500),
      ipAddress: meta.ipAddress?.slice(0, 64),
      expiresAt: refreshExpiresAt,
      refreshTokens: {
        create: {
          userId: user.id,
          familyId,
          tokenHash,
          expiresAt: refreshExpiresAt,
        },
      },
    },
  });

  const accessToken = signAccessToken(user, session.id);
  return {
    accessToken,
    refreshToken: rawRefresh,
    expiresIn: env.JWT_ACCESS_EXPIRES_IN,
  };
}

export async function registerUser(
  input: {
    email: string;
    password: string;
    firstName: string;
    lastName: string;
    phone?: string;
    preferredCurrency?: string;
  },
  meta: { userAgent?: string; ipAddress?: string; requestId?: string }
) {
  const existing = await prisma.user.findUnique({ where: { email: input.email } });
  if (existing) {
    throw new ConflictError('An account with this email already exists', undefined, 'EMAIL_EXISTS');
  }

  const passwordHash = await bcrypt.hash(input.password, 10);
  const travelerRole = await prisma.role.upsert({
    where: { code: RoleCode.TRAVELER },
    update: {},
    create: { code: RoleCode.TRAVELER, name: 'Traveler', description: 'Standard customer' },
  });

  const user = await prisma.user.create({
    data: {
      email: input.email,
      passwordHash,
      firstName: input.firstName,
      lastName: input.lastName,
      phone: input.phone ?? null,
      preferredCurrency: input.preferredCurrency ?? 'USD',
      userRoles: {
        create: { roleId: travelerRole.id },
      },
    },
    include: {
      userRoles: { include: { role: true } },
    },
  });

  const userDto: AuthUserDTO = {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    phone: user.phone,
    preferredCurrency: user.preferredCurrency,
    roles: user.userRoles.map((ur) => ur.role.code),
    status: user.status,
  };

  const tokens = await createSessionAndTokens(userDto, meta);

  await recordAuditLog({
    actorId: user.id,
    actorRole: RoleCode.TRAVELER,
    action: 'USER_REGISTERED',
    resourceType: 'user',
    resourceId: user.id,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
  });

  return { user: userDto, tokens };
}

export async function loginUser(
  input: { email: string; password: string },
  meta: { userAgent?: string; ipAddress?: string; requestId?: string }
) {
  const user = await prisma.user.findUnique({
    where: { email: input.email },
    include: { userRoles: { include: { role: true } } },
  });

  if (!user) {
    throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  if (user.status !== UserStatus.ACTIVE) {
    throw new ForbiddenError('Account is suspended or inactive', 'ACCOUNT_INACTIVE');
  }

  const valid = await bcrypt.compare(input.password, user.passwordHash);
  if (!valid) {
    throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  });

  const userDto: AuthUserDTO = {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    phone: user.phone,
    preferredCurrency: user.preferredCurrency,
    roles: user.userRoles.map((ur) => ur.role.code),
    status: user.status,
  };

  const tokens = await createSessionAndTokens(userDto, meta);

  await recordAuditLog({
    actorId: user.id,
    actorRole: userDto.roles[0],
    action: 'USER_LOGIN',
    resourceType: 'session',
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
  });

  return { user: userDto, tokens };
}

export async function rotateRefreshToken(
  rawRefreshToken: string,
  meta: { ipAddress?: string; requestId?: string }
) {
  const tokenHash = sha256(rawRefreshToken);
  const existing = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    include: {
      session: true,
      user: { include: { userRoles: { include: { role: true } } } },
    },
  });

  if (!existing) {
    throw new UnauthorizedError('Invalid refresh token', 'INVALID_REFRESH_TOKEN');
  }

  // Reuse detection: if token was already revoked, revoke entire family
  if (existing.revokedAt) {
    await prisma.refreshToken.updateMany({
      where: { familyId: existing.familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await prisma.session.update({
      where: { id: existing.sessionId },
      data: { revokedAt: new Date() },
    });
    await recordAuditLog({
      actorId: existing.userId,
      action: 'REFRESH_TOKEN_REUSE_DETECTED',
      resourceType: 'refresh_token',
      resourceId: existing.familyId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
    });
    throw new UnauthorizedError('Refresh token reuse detected; session revoked', 'TOKEN_REUSE_DETECTED');
  }

  if (existing.expiresAt <= new Date() || existing.session.revokedAt) {
    throw new UnauthorizedError('Refresh token expired', 'REFRESH_TOKEN_EXPIRED');
  }

  if (existing.user.status !== UserStatus.ACTIVE) {
    throw new ForbiddenError('Account is inactive', 'ACCOUNT_INACTIVE');
  }

  const newRawRefresh = randomToken(48);
  const newTokenHash = sha256(newRawRefresh);
  const newExpiresAt = new Date(Date.now() + parseDurationMs(env.JWT_REFRESH_EXPIRES_IN));

  await prisma.$transaction(async (tx) => {
    const created = await tx.refreshToken.create({
      data: {
        userId: existing.userId,
        sessionId: existing.sessionId,
        familyId: existing.familyId,
        tokenHash: newTokenHash,
        expiresAt: newExpiresAt,
      },
    });
    await tx.refreshToken.update({
      where: { id: existing.id },
      data: { revokedAt: new Date(), replacedById: created.id },
    });
  });

  const userDto: AuthUserDTO = {
    id: existing.user.id,
    email: existing.user.email,
    firstName: existing.user.firstName,
    lastName: existing.user.lastName,
    phone: existing.user.phone,
    preferredCurrency: existing.user.preferredCurrency,
    roles: existing.user.userRoles.map((ur) => ur.role.code),
    status: existing.user.status,
  };

  const accessToken = signAccessToken(userDto, existing.sessionId);
  return {
    user: userDto,
    tokens: {
      accessToken,
      refreshToken: newRawRefresh,
      expiresIn: env.JWT_ACCESS_EXPIRES_IN,
    },
  };
}

export async function logoutSession(rawRefreshToken?: string, sessionId?: string): Promise<void> {
  if (rawRefreshToken) {
    const tokenHash = sha256(rawRefreshToken);
    const existing = await prisma.refreshToken.findUnique({ where: { tokenHash } });
    if (existing) {
      await prisma.$transaction([
        prisma.refreshToken.updateMany({
          where: { familyId: existing.familyId, revokedAt: null },
          data: { revokedAt: new Date() },
        }),
        prisma.session.update({
          where: { id: existing.sessionId },
          data: { revokedAt: new Date() },
        }),
      ]);
      return;
    }
  }
  if (sessionId) {
    await prisma.$transaction([
      prisma.refreshToken.updateMany({
        where: { sessionId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      prisma.session.updateMany({
        where: { id: sessionId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
  }
}

export async function getUserProfile(userId: string): Promise<AuthUserDTO> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { userRoles: { include: { role: true } } },
  });
  if (!user) {
    throw new UnauthorizedError('User not found');
  }
  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    phone: user.phone,
    preferredCurrency: user.preferredCurrency,
    roles: user.userRoles.map((ur) => ur.role.code),
    status: user.status,
  };
}

export async function requestPasswordReset(
  email: string,
  meta: { ipAddress?: string; requestId?: string }
): Promise<{ resetTokenIssued: boolean; sandboxToken?: string }> {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || user.status !== UserStatus.ACTIVE) {
    return { resetTokenIssued: false };
  }

  const rawToken = randomToken(32);
  const tokenHash = sha256(rawToken);
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000);

  await prisma.passwordResetToken.create({
    data: {
      userId: user.id,
      tokenHash,
      expiresAt,
    },
  });

  await recordAuditLog({
    actorId: user.id,
    action: 'PASSWORD_RESET_REQUESTED',
    resourceType: 'user',
    resourceId: user.id,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
  });

  // Expose raw token only in non-production for automated testing/sandbox verification
  return {
    resetTokenIssued: true,
    ...(env.NODE_ENV !== 'production' ? { sandboxToken: rawToken } : {}),
  };
}

export async function resetPasswordWithToken(
  rawToken: string,
  newPassword: string,
  meta: { ipAddress?: string; requestId?: string }
): Promise<void> {
  const tokenHash = sha256(rawToken);
  const record = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
    include: { user: true },
  });

  if (!record || record.usedAt || record.expiresAt <= new Date()) {
    throw new UnauthorizedError('Invalid or expired password reset token', 'INVALID_RESET_TOKEN');
  }

  const passwordHash = await bcrypt.hash(newPassword, 10);

  await prisma.$transaction([
    prisma.user.update({
      where: { id: record.userId },
      data: { passwordHash },
    }),
    prisma.passwordResetToken.update({
      where: { id: record.id },
      data: { usedAt: new Date() },
    }),
    prisma.refreshToken.updateMany({
      where: { userId: record.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
    prisma.session.updateMany({
      where: { userId: record.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
  ]);

  await recordAuditLog({
    actorId: record.userId,
    action: 'PASSWORD_RESET_COMPLETED',
    resourceType: 'user',
    resourceId: record.userId,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
  });
}
