// Types shared inside or outside the analytics module.
import { z } from 'zod'
import { SubscriptionStatus } from '../../../generated/prisma/enums'
import { AnalyticsValidation } from './analytics.validation'

export type TSummaryQuery = z.infer<typeof AnalyticsValidation.summary>
export type TTrendQuery = z.infer<typeof AnalyticsValidation.mrr>
export type TRenewalsQuery = z.infer<typeof AnalyticsValidation.renewals>

/** Statuses whose subscriptions count towards MRR. Trials and paused subscriptions bring in no revenue. */
export const MRR_STATUSES: SubscriptionStatus[] = ['ACTIVE', 'PAST_DUE']

/** Statuses of a customer the merchant still has: the base for churn. */
export const RETAINED_STATUSES: SubscriptionStatus[] = ['ACTIVE', 'PAST_DUE', 'PAUSED']

/** Statuses that will bill on nextBillingAt. */
export const RENEWING_STATUSES: SubscriptionStatus[] = ['TRIALING', 'ACTIVE', 'PAST_DUE']

/** One calendar month in the merchant's timezone, as a UTC range [start, end). */
export interface IMonthRange {
  month: string // "2026-12"
  start: Date
  end: Date
}
