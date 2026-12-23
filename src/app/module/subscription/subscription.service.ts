import httpStatus from 'http-status'
import { AppError } from '../../errors/AppError'
import { prisma } from '../../lib/prisma'
import { paginationHelper } from '../../utils/pagination'
import { getNow } from '../../utils/clock'
import { logActivity } from '../../utils/activityLog'
import { BillingInterval, SubscriptionStatus } from '../../../generated/prisma/enums'

const addInterval = (date: Date, interval: BillingInterval, count: number, anchorDay: number) => {
  const result = new Date(date)
  if (interval === 'DAY') result.setUTCDate(result.getUTCDate() + count)
  else if (interval === 'WEEK') result.setUTCDate(result.getUTCDate() + 7 * count)
  else {
    const months = interval === 'YEAR' ? 12 * count : count
    const day = result.getUTCDate()
    result.setUTCDate(1)
    result.setUTCMonth(result.getUTCMonth() + months)
    const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate()
    result.setUTCDate(Math.min(anchorDay || day, lastDay))
  }
  return result
}

export const SubscriptionService = {
  async create(merchantId: string, actorUserId: string, input: any) {
    const [customer, plan] = await Promise.all([
      prisma.customer.findFirst({ where: { id: input.customerId, merchantId, deletedAt: null } }),
      prisma.plan.findFirst({ where: { id: input.planId, merchantId, isActive: true }, include: { product: true } }),
    ])
    if (!customer) throw new AppError(httpStatus.NOT_FOUND, 'Customer not found', 'CUSTOMER_NOT_FOUND')
    if (!plan || !plan.product.isActive) throw new AppError(httpStatus.NOT_FOUND, 'Active plan not found', 'PLAN_NOT_FOUND')
    const now = await getNow(merchantId)
    const startDate = input.startDate ? new Date(input.startDate) : now
    if (Number.isNaN(startDate.getTime())) throw new AppError(httpStatus.BAD_REQUEST, 'Invalid startDate', 'INVALID_START_DATE')
    const trialDays = input.skipTrial ? 0 : plan.trialDays
    const trialEnd = trialDays > 0 ? new Date(startDate.getTime() + trialDays * 86400000) : null
    const periodEnd = trialEnd ?? addInterval(startDate, plan.interval, plan.intervalCount, startDate.getUTCDate())
    const status: SubscriptionStatus = trialEnd ? 'TRIALING' : 'ACTIVE'
    return prisma.$transaction(async tx => {
      const subscription = await tx.subscription.create({ data: {
        merchantId, customerId: customer.id, planId: plan.id, status,
        amount: plan.amount, currency: plan.currency, interval: plan.interval, intervalCount: plan.intervalCount, setupFee: plan.setupFee,
        startDate, trialEnd, currentPeriodStart: startDate, currentPeriodEnd: periodEnd,
        billingAnchorDay: startDate.getUTCDate(), nextBillingAt: periodEnd,
      }, include: { customer: true, plan: true } })
      await tx.subscriptionEvent.create({ data: { merchantId, subscriptionId: subscription.id, type: 'CREATED', fromStatus: null, toStatus: status, occurredAt: now, meta: { startDate: startDate.toISOString(), skipTrial: input.skipTrial } } })
      if (trialEnd) await tx.subscriptionEvent.create({ data: { merchantId, subscriptionId: subscription.id, type: 'TRIAL_STARTED', fromStatus: null, toStatus: 'TRIALING', occurredAt: now, meta: { trialEnd: trialEnd.toISOString() } } })
      else await tx.subscriptionEvent.create({ data: { merchantId, subscriptionId: subscription.id, type: 'ACTIVATED', fromStatus: null, toStatus: 'ACTIVE', occurredAt: now, meta: { reason: 'No trial configured or trial skipped' } } })
      await logActivity(tx, { merchantId, actorUserId, action: 'subscription.create', entityType: 'Subscription', entityId: subscription.id, after: subscription })
      return subscription
    })
  },
  async list(merchantId: string, query: any) {
    const pagination = paginationHelper.getPagination(query)
    const where: any = { merchantId }
    if (query.status) where.status = query.status
    if (query.customerId) where.customerId = query.customerId
    const [data, total] = await prisma.$transaction([
      prisma.subscription.findMany({ where, skip: pagination.skip, take: pagination.take, orderBy: { createdAt: 'desc' }, include: { customer: { select: { id: true, name: true, email: true } }, plan: { select: { id: true, name: true, amount: true, currency: true, interval: true, intervalCount: true } } } }),
      prisma.subscription.count({ where }),
    ])
    return { data, meta: paginationHelper.getMeta(pagination, total) }
  },
  async get(merchantId: string, id: string) {
    const subscription = await prisma.subscription.findFirst({ where: { id, merchantId }, include: { customer: true, plan: true, events: { orderBy: { occurredAt: 'desc' } }, invoices: { orderBy: { createdAt: 'desc' } } } })
    if (!subscription) throw new AppError(httpStatus.NOT_FOUND, 'Subscription not found', 'SUBSCRIPTION_NOT_FOUND')
    return subscription
  },
  async cancel(merchantId: string, actorUserId: string, id: string, input: any) {
    const before = await prisma.subscription.findFirst({ where: { id, merchantId } })
    if (!before) throw new AppError(httpStatus.NOT_FOUND, 'Subscription not found', 'SUBSCRIPTION_NOT_FOUND')
    if (['CANCELED','EXPIRED'].includes(before.status)) throw new AppError(httpStatus.CONFLICT, 'Subscription is already ended', 'SUBSCRIPTION_ALREADY_ENDED')
    if (before.status === 'PAUSED' && input.immediately !== true) throw new AppError(httpStatus.CONFLICT, 'A paused subscription can only be canceled immediately', 'INVALID_SUBSCRIPTION_STATE')
    const now = await getNow(merchantId)
    return prisma.$transaction(async tx => {
      const immediately = input.immediately === true
      const updated = await tx.subscription.update({ where: { id }, data: immediately ? { status: 'CANCELED', canceledAt: now, cancelAtPeriodEnd: false, nextBillingAt: null, cancelReason: input.reason ?? null } : { cancelAtPeriodEnd: true, cancelReason: input.reason ?? null } })
      await tx.subscriptionEvent.create({ data: { merchantId, subscriptionId: id, type: immediately ? 'CANCELED' : 'CANCEL_SCHEDULED', fromStatus: before.status, toStatus: immediately ? 'CANCELED' : before.status, occurredAt: now, meta: { reason: input.reason ?? null, cancelAtPeriodEnd: !immediately } } })
      await logActivity(tx, { merchantId, actorUserId, action: immediately ? 'subscription.cancel' : 'subscription.cancel_scheduled', entityType: 'Subscription', entityId: id, before, after: updated })
      return updated
    })
  },
  async pause(merchantId: string, actorUserId: string, id: string) {
    const before = await prisma.subscription.findFirst({ where: { id, merchantId } })
    if (!before) throw new AppError(httpStatus.NOT_FOUND, 'Subscription not found', 'SUBSCRIPTION_NOT_FOUND')
    if (!['ACTIVE','TRIALING'].includes(before.status)) throw new AppError(httpStatus.CONFLICT, 'Only active or trialing subscriptions can be paused', 'INVALID_SUBSCRIPTION_STATE')
    const now = await getNow(merchantId)
    return prisma.$transaction(async tx => {
      const updated = await tx.subscription.update({ where: { id }, data: { status: 'PAUSED', pausedAt: now, nextBillingAt: null } })
      await tx.subscriptionEvent.create({ data: { merchantId, subscriptionId: id, type: 'PAUSED', fromStatus: before.status, toStatus: 'PAUSED', occurredAt: now } })
      await logActivity(tx, { merchantId, actorUserId, action: 'subscription.pause', entityType: 'Subscription', entityId: id, before, after: updated })
      return updated
    })
  },
  async resume(merchantId: string, actorUserId: string, id: string) {
    const before = await prisma.subscription.findFirst({ where: { id, merchantId } })
    if (!before) throw new AppError(httpStatus.NOT_FOUND, 'Subscription not found', 'SUBSCRIPTION_NOT_FOUND')
    if (before.status !== 'PAUSED') throw new AppError(httpStatus.CONFLICT, 'Only paused subscriptions can be resumed', 'INVALID_SUBSCRIPTION_STATE')
    const now = await getNow(merchantId)
    const periodEnd = addInterval(now, before.interval, before.intervalCount, now.getUTCDate())
    return prisma.$transaction(async tx => {
      const updated = await tx.subscription.update({ where: { id }, data: { status: 'ACTIVE', pausedAt: null, startDate: now, currentPeriodStart: now, currentPeriodEnd: periodEnd, nextBillingAt: periodEnd, billingAnchorDay: now.getUTCDate(), trialEnd: null } })
      await tx.subscriptionEvent.create({ data: { merchantId, subscriptionId: id, type: 'RESUMED', fromStatus: 'PAUSED', toStatus: 'ACTIVE', occurredAt: now, meta: { newPeriodStart: now.toISOString(), newPeriodEnd: periodEnd.toISOString() } } })
      await logActivity(tx, { merchantId, actorUserId, action: 'subscription.resume', entityType: 'Subscription', entityId: id, before, after: updated })
      return updated
    })
  },
}
