import { Router, Request, Response, NextFunction } from 'express';
import { validateRequest } from '../../middleware/validate';
import { authenticate, optionalAuthenticate } from '../../middleware/auth';
import { authRateLimiter } from '../../middleware/rate-limit';
import { sendCreated, sendSuccess } from '../../common/response';
import { env } from '../../config/env';
import {
  forgotPasswordSchema,
  loginSchema,
  refreshSchema,
  registerSchema,
  resetPasswordSchema,
} from './auth.schema';
import {
  getUserProfile,
  loginUser,
  logoutSession,
  registerUser,
  requestPasswordReset,
  resetPasswordWithToken,
  rotateRefreshToken,
} from './auth.service';
import { UnauthorizedError } from '../../common/errors';

const router = Router();

function setAuthCookies(res: Response, accessToken: string, refreshToken: string) {
  const baseOptions = {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: 'lax' as const,
    path: '/',
  };
  res.cookie('ts_access_token', accessToken, { ...baseOptions, maxAge: 15 * 60 * 1000 });
  res.cookie('ts_refresh_token', refreshToken, { ...baseOptions, maxAge: 7 * 24 * 60 * 60 * 1000 });
}

router.post(
  '/register',
  authRateLimiter,
  validateRequest({ body: registerSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await registerUser(req.body, {
        userAgent: req.header('user-agent'),
        ipAddress: req.ip,
        requestId: res.locals.requestId,
      });
      setAuthCookies(res, result.tokens.accessToken, result.tokens.refreshToken);
      sendCreated(res, result);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/login',
  authRateLimiter,
  validateRequest({ body: loginSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await loginUser(req.body, {
        userAgent: req.header('user-agent'),
        ipAddress: req.ip,
        requestId: res.locals.requestId,
      });
      setAuthCookies(res, result.tokens.accessToken, result.tokens.refreshToken);
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/refresh',
  authRateLimiter,
  validateRequest({ body: refreshSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const token =
        (req.body?.refreshToken as string | undefined) ??
        (req.cookies?.ts_refresh_token as string | undefined);
      if (!token) {
        throw new UnauthorizedError('Refresh token is required');
      }
      const result = await rotateRefreshToken(token, {
        ipAddress: req.ip,
        requestId: res.locals.requestId,
      });
      setAuthCookies(res, result.tokens.accessToken, result.tokens.refreshToken);
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/logout',
  optionalAuthenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const token =
        (req.body?.refreshToken as string | undefined) ??
        (req.cookies?.ts_refresh_token as string | undefined);
      await logoutSession(token, req.user?.sessionId);
      res.clearCookie('ts_access_token', { path: '/' });
      res.clearCookie('ts_refresh_token', { path: '/' });
      sendSuccess(res, { loggedOut: true });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/me', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const profile = await getUserProfile(req.user!.id);
    sendSuccess(res, profile);
  } catch (err) {
    next(err);
  }
});

router.post(
  '/forgot-password',
  authRateLimiter,
  validateRequest({ body: forgotPasswordSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await requestPasswordReset(req.body.email, {
        ipAddress: req.ip,
        requestId: res.locals.requestId,
      });
      sendSuccess(res, {
        accepted: true,
        message: `If an account exists for ${req.body.email}, password reset instructions have been queued.`,
        ...(result.sandboxToken ? { sandboxToken: result.sandboxToken } : {}),
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/reset-password',
  authRateLimiter,
  validateRequest({ body: resetPasswordSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      await resetPasswordWithToken(req.body.token, req.body.newPassword, {
        ipAddress: req.ip,
        requestId: res.locals.requestId,
      });
      sendSuccess(res, { reset: true });
    } catch (err) {
      next(err);
    }
  }
);

export const authRoutes = router;
