import type { IMailInput } from '../../lib/mailer'

export type TNotificationEmailType =
  | 'TEAM_INVITATION'
  | 'INVOICE_ISSUED'
  | 'PAYMENT_RECEIPT'
  | 'RENEWAL_REMINDER'

export interface ISendNotificationEmailInput {
  merchantId: string
  type: TNotificationEmailType | string
  recipient: string
  relatedEntityType?: string
  relatedEntityId?: string
  mail: Omit<IMailInput, 'to'>
  /** When true, rethrows mailer errors after marking the Notification row FAILED. */
  rethrowOnError?: boolean
}
