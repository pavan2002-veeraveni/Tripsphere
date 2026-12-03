import { Router, Request, Response, NextFunction } from 'express';
import { NotificationStatus } from '@prisma/client';
import { prisma } from '../../config/database';
import { authenticate } from '../../middleware/auth';
import { sendSuccess } from '../../common/response';
import { NotFoundError, ForbiddenError } from '../../common/errors';

const router = Router();

router.get('/', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const notifications = await prisma.notification.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    const unreadCount = notifications.filter((n) => n.status !== NotificationStatus.READ).length;
    sendSuccess(res, { notifications, unreadCount });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/read', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const existing = await prisma.notification.findUnique({ where: { id: String(req.params.id) } });
    if (!existing) throw new NotFoundError('Notification not found');
    if (existing.userId !== req.user!.id) throw new ForbiddenError('Cannot modify another user notification');

    const updated = await prisma.notification.update({
      where: { id: existing.id },
      data: { status: NotificationStatus.READ, readAt: new Date() },
    });
    sendSuccess(res, updated);
  } catch (err) {
    next(err);
  }
});

export const notificationsRoutes = router;
