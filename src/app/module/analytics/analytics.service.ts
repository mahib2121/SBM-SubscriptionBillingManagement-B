import { Prisma } from '../../../generated/prisma/client'
import { BillingInterval, SubscriptionEventType, SubscriptionStatus } from '../../../generated/prisma/enums'
import { prisma } from '../../lib/prisma'
import { getNow } from '../../utils/clock'
import { money, TMoneyInput } from '../../utils/money'
import { paginationHelper } from '../../utils/pagination'
import { getZonedParts, zonedTimeToUtc } from '../../utils/timezone'
import {
  IMonthRange,
  MRR_STATUSES,
  RENEWING_STATUSES,
  RETAINED_STATUSES,
  TRenewalsQuery,
  TSummaryQuery,
  TTrendQuery,
} from './analytics.interface'

const DAY_MS = 24 * 60 * 60 * 1000

// ─── Pure helpers (exported for unit tests) ──────────────

/**
 * The monthly value of a price: MONTH x 3 at 3000 is 1000 a month, YEAR at 12000 is 1000,
 * WEEK uses 52 weeks a year and DAY 365 days. Not rounded: round the total, not each part.
 */
const monthlyAmount = (amount: TMoneyInput, interval: BillingInterval, intervalCount: number): Prisma.Decimal => {
  const value = new Prisma.Decimal(amount)
  switch (interval) {
    case 'MONTH':
      return value.div(intervalCount)
    case 'YEAR':
      return value.div(12 * intervalCount)
    case 'WEEK':
      return value.mul(52).div(12 * intervalCount)
    case 'DAY':
      return value.mul(365).div(12 * intervalCount)
  }
}

/** The last `count` calendar months in the timezone, oldest first, ending with the month that holds `now`. */
const monthRanges = (now: Date, timeZone: string, count: number): IMonthRange[] => {
  const local = getZonedParts(now, timeZone)
  const startOf = (year: number, month: number) =>
    zonedTimeToUtc({ year, month, day: 1, hour: 0, minute: 0, second: 0, millisecond: 0 }, timeZone)
  const ranges: IMonthRange[] = []
  for (let i = count - 1; i >= 0; i--) {
    // Month numbers below 1 roll back into the previous year, like Date.UTC.
    const start = startOf(local.year, local.month - i)
    const end = startOf(local.year, local.month - i + 1)
    const parts = getZonedParts(start, timeZone)
    ranges.push({ month: `${parts.year}-${String(parts.month).padStart(2, '0')}`, start, end })
  }
  return ranges
}

interface IEventLite {
  type: SubscriptionEventType
  fromStatus: SubscriptionStatus | null
  toStatus: SubscriptionStatus
  occurredAt: Date
}

/** A subscription's status at an instant, from its events sorted oldest first. null if it did not exist yet. */
const statusAt = (events: IEventLite[], at: Date): SubscriptionStatus | null => {
  let status: SubscriptionStatus | null = null
  for (const event of events) {
    if (event.occurredAt.getTime() > at.getTime()) break
    status = event.toStatus
  }
  return status
}

/** count / base as a percentage with two decimals, e.g. "3.45". null when the base is 0. */
const percent = (count: number, base: number): string | null =>
  base === 0 ? null : new Prisma.Decimal(count).mul(100).div(base).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2)

// ─── Data access ─────────────────────────────────────────

/** Business "now", the merchant's timezone and the currency to report money in. */
const getContext = async (merchantId: string, currency?: string) => {
  const [now, merchant] = await Promise.all([
    getNow(merchantId),
    prisma.merchant.findUniqueOrThrow({ where: { id: merchantId }, select: { timezone: true, defaultCurrency: true } }),
  ])
  return { now, timeZone: merchant.timezone, currency: currency ?? merchant.defaultCurrency }
}

/** Every subscription of the merchant that existed before `until`, with its events up to then, oldest first. */
const loadHistory = (merchantId: string, until: Date) =>
  prisma.subscription.findMany({
    where: { merchantId, events: { some: { occurredAt: { lte: until } } } },
    select: {
      amount: true,
      currency: true,
      interval: true,
      intervalCount: true,
      events: {
        where: { merchantId, occurredAt: { lte: until } },
        select: { type: true, fromStatus: true, toStatus: true, occurredAt: true },
        orderBy: [{ occurredAt: 'asc' }, { createdAt: 'asc' }],
      },
    },
  })

export const AnalyticsService = {
  monthlyAmount,
  monthRanges,
  statusAt,
  percent,

  /** The dashboard numbers. Counts cover every currency; money is in `currency` (default: the merchant's). */
  async summary(merchantId: string, query: TSummaryQuery) {
    const { now, timeZone, currency } = await getContext(merchantId, query.currency)
    const [thisMonth] = monthRanges(now, timeZone, 1)
    const renewalsUntil = new Date(now.getTime() + 30 * DAY_MS)

    const [mrrSubscriptions, byStatus, newThisMonth, canceledThisMonth, renewalsNext30Days, overdue] = await Promise.all([
      prisma.subscription.findMany({
        where: { merchantId, currency, status: { in: MRR_STATUSES } },
        select: { amount: true, interval: true, intervalCount: true },
      }),
      prisma.subscription.groupBy({ by: ['status'], where: { merchantId }, _count: { _all: true } }),
      prisma.subscriptionEvent.count({ where: { merchantId, type: 'CREATED', occurredAt: { gte: thisMonth.start, lt: thisMonth.end } } }),
      prisma.subscriptionEvent.count({ where: { merchantId, type: 'CANCELED', occurredAt: { gte: thisMonth.start, lt: thisMonth.end } } }),
      prisma.subscription.count({
        where: { merchantId, status: { in: RENEWING_STATUSES }, cancelAtPeriodEnd: false, nextBillingAt: { gte: now, lte: renewalsUntil } },
      }),
      prisma.invoice.aggregate({
        where: { merchantId, currency, status: 'OVERDUE' },
        _sum: { total: true, amountPaid: true },
        _count: { _all: true },
      }),
    ])

    const mrr = mrrSubscriptions.reduce((sum, s) => sum.add(monthlyAmount(s.amount, s.interval, s.intervalCount)), new Prisma.Decimal(0))
    const count = (status: SubscriptionStatus) => byStatus.find(row => row.status === status)?._count._all ?? 0
    const overdueAmount = new Prisma.Decimal(overdue._sum.total ?? 0).sub(overdue._sum.amountPaid ?? 0)

    return {
      asOf: now,
      currency,
      mrr: money.format(mrr),
      arr: money.format(mrr.mul(12)),
      activeSubscriptions: count('ACTIVE'),
      trialing: count('TRIALING'),
      pastDue: count('PAST_DUE'),
      paused: count('PAUSED'),
      newThisMonth,
      canceledThisMonth,
      renewalsNext30Days,
      overdueInvoices: overdue._count._all,
      overdueAmount: money.format(overdueAmount),
    }
  },

  /**
   * MRR at the end of each month (or now, for the current month), rebuilt from subscription events.
   * Uses each subscription's current price.
   */
  async mrr(merchantId: string, query: TTrendQuery) {
    const { now, timeZone, currency } = await getContext(merchantId, query.currency)
    const months = monthRanges(now, timeZone, query.months)
    const subscriptions = await loadHistory(merchantId, now)

    const points = months.map(range => {
      const at = range.end.getTime() <= now.getTime() ? new Date(range.end.getTime() - 1) : now
      let mrr = new Prisma.Decimal(0)
      let activeSubscriptions = 0
      for (const s of subscriptions) {
        const status = statusAt(s.events, at)
        if (!status || !MRR_STATUSES.includes(status)) continue
        activeSubscriptions++
        if (s.currency === currency) mrr = mrr.add(monthlyAmount(s.amount, s.interval, s.intervalCount))
      }
      return { month: range.month, mrr: money.format(mrr), activeSubscriptions }
    })

    return { asOf: now, currency, months: points }
  },

  /**
   * Per month: new subscriptions, cancellations, and churn. A subscription churns when it moves from
   * ACTIVE, PAST_DUE or PAUSED to CANCELED or EXPIRED. churnRate = churned / retained at the start of the month.
   */
  async churn(merchantId: string, query: TTrendQuery) {
    const { now, timeZone, currency } = await getContext(merchantId, query.currency)
    const months = monthRanges(now, timeZone, query.months)
    const subscriptions = await loadHistory(merchantId, now)

    const points = months.map(range => {
      const beforeStart = new Date(range.start.getTime() - 1)
      let startingSubscriptions = 0
      let newSubscriptions = 0
      let cancellations = 0
      let churned = 0
      let churnedMrr = new Prisma.Decimal(0)

      for (const s of subscriptions) {
        const startStatus = statusAt(s.events, beforeStart)
        if (startStatus && RETAINED_STATUSES.includes(startStatus)) startingSubscriptions++

        for (const event of s.events) {
          const t = event.occurredAt.getTime()
          if (t < range.start.getTime() || t >= range.end.getTime()) continue
          if (event.type === 'CREATED') newSubscriptions++
          if (event.type === 'CANCELED') cancellations++
          const left = event.type === 'CANCELED' || event.type === 'EXPIRED'
          if (left && event.fromStatus && RETAINED_STATUSES.includes(event.fromStatus)) {
            churned++
            if (s.currency === currency) churnedMrr = churnedMrr.add(monthlyAmount(s.amount, s.interval, s.intervalCount))
          }
        }
      }

      return {
        month: range.month,
        startingSubscriptions,
        newSubscriptions,
        cancellations,
        churned,
        churnRate: percent(churned, startingSubscriptions),
        churnedMrr: money.format(churnedMrr),
      }
    })

    return { asOf: now, currency, months: points }
  },

  /** Subscriptions that will bill within the next `days` days, soonest first. */
  async renewals(merchantId: string, query: TRenewalsQuery) {
    const now = await getNow(merchantId)
    const until = new Date(now.getTime() + query.days * DAY_MS)
    const pagination = paginationHelper.getPagination(query)
    const where: Prisma.SubscriptionWhereInput = {
      merchantId,
      status: { in: RENEWING_STATUSES },
      cancelAtPeriodEnd: false,
      nextBillingAt: { gte: now, lte: until },
    }
    const [data, total] = await prisma.$transaction([
      prisma.subscription.findMany({
        where,
        skip: pagination.skip,
        take: pagination.take,
        orderBy: [{ nextBillingAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          status: true,
          amount: true,
          currency: true,
          interval: true,
          intervalCount: true,
          nextBillingAt: true,
          trialEnd: true,
          customer: { select: { id: true, name: true, email: true } },
          plan: { select: { id: true, name: true } },
        },
      }),
      prisma.subscription.count({ where }),
    ])
    return { data: money.formatDeep(data), meta: paginationHelper.getMeta(pagination, total) }
  },
}
