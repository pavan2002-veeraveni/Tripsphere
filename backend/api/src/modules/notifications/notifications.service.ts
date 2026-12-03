import { NotificationChannel, NotificationStatus, Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { emailAdapter } from '../../integrations/email.adapter';
import { enqueueJob, QUEUE_NAMES } from '../../queues/queue.service';
import { logger } from '../../config/logger';

export interface CreateNotificationInput {
  userId: string;
  userEmail?: string;
  type: string;
  title: string;
  message: string;
  metadata?: Record<string, unknown>;
  sendEmail?: boolean;
}

export async function dispatchNotification(input: CreateNotificationInput): Promise<void> {
  try {
    const inApp = await prisma.notification.create({
      data: {
        userId: input.userId,
        channel: NotificationChannel.IN_APP,
        type: input.type,
        title: input.title,
        message: input.message,
        metadata: (input.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
        status: NotificationStatus.SENT,
      },
    });

    if (input.sendEmail && input.userEmail) {
      const emailNotif = await prisma.notification.create({
        data: {
          userId: input.userId,
          channel: NotificationChannel.EMAIL,
          type: input.type,
          title: input.title,
          message: input.message,
          metadata: (input.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
          status: NotificationStatus.PENDING,
        },
      });

      const queued = await enqueueJob(QUEUE_NAMES.NOTIFICATIONS, 'send-email-notification', {
        notificationId: emailNotif.id,
        to: input.userEmail,
        subject: input.title,
        body: input.message,
      });

      if (!queued) {
        // Inline fallback delivery via mock SMTP adapter when Redis queue is offline
        const result = await emailAdapter.sendEmail({
          to: input.userEmail,
          subject: input.title,
          body: input.message,
        });
        await prisma.$transaction([
          prisma.notification.update({
            where: { id: emailNotif.id },
            data: { status: result.delivered ? NotificationStatus.SENT : NotificationStatus.FAILED },
          }),
          prisma.notificationDeliveryLog.create({
            data: {
              notificationId: emailNotif.id,
              provider: result.provider,
              attemptNumber: 1,
              status: result.delivered ? 'DELIVERED' : 'FAILED',
              providerMsgId: result.messageId,
              deliveredAt: result.delivered ? new Date() : null,
            },
          }),
        ]);
      }
    }

    logger.debug({ notificationId: inApp.id, type: input.type }, 'Notification created');
  } catch (err) {
    logger.error({ err, userId: input.userId, type: input.type }, 'Notification dispatch failed');
  }
}
