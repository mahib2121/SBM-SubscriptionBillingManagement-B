import { mailer } from '../../lib/mailer'
import { prisma } from '../../lib/prisma'
import { getNow } from '../../utils/clock'
import { getDashboardAlerts } from './notification.alerts'
import type { ISendNotificationEmailInput } from './notification.interface'

/**
 * Queues a Notification row in PostgreSQL, delivers the email via Nodemailer,
 * and marks the row SENT or FAILED. Never call inside a database transaction.
 */
const sendEmail = async (input: ISendNotificationEmailInput) => {
  const recipient = input.recipient.trim()
  const canPersist = Boolean(prisma.notification?.create)

  const notification = canPersist
    ? await prisma.notification.create({
        data: {
          merchantId: input.merchantId,
          channel: 'EMAIL',
          type: input.type,
          recipient,
          status: 'QUEUED',
          relatedEntityType: input.relatedEntityType ?? null,
          relatedEntityId: input.relatedEntityId ?? null,
        },
      })
    : null

  if (!recipient) {
    if (notification) {
      await prisma.notification.update({
        where: { id: notification.id },
        data: { status: 'FAILED', error: 'NO_RECIPIENT' },
      })
    }
    return { notificationId: notification?.id ?? null, sent: false }
  }

  try {
    await mailer.sendMail({ to: recipient, ...input.mail })
    if (notification) {
      const sentAt = await getNow(input.merchantId)
      await prisma.notification.update({
        where: { id: notification.id },
        data: { status: 'SENT', sentAt, error: null },
      })
    }
    return { notificationId: notification?.id ?? null, sent: true }
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 500) : 'EMAIL_SEND_FAILED'
    if (notification) {
      await prisma.notification.update({
        where: { id: notification.id },
        data: { status: 'FAILED', error: message || 'EMAIL_SEND_FAILED' },
      })
    }
    if (input.rethrowOnError) throw error
    return { notificationId: notification?.id ?? null, sent: false }
  }
}

export const NotificationService = {
  sendEmail,
  getDashboardAlerts,
}
