import httpStatus from 'http-status'
import { AppError } from '../../errors/AppError'
import { prisma } from '../../lib/prisma'
import { paginationHelper } from '../../utils/pagination'
import { getNow } from '../../utils/clock'
import { logActivity } from '../../utils/activityLog'
import { money } from '../../utils/money'
import { addBillingInterval, getLocalDay } from '../../utils/timezone'
import { SubscriptionStatus } from '../../../generated/prisma/enums'
import { buildSubscriptionInvoiceLines, InvoiceService } from '../invoice/invoice.service'

/** Periods and the billing anchor day are calculated in the merchant's timezone. */
const getMerchantTimezone = async (merchantId: string) => {
  const merchant = await prisma.merchant.findUnique({ where: { id: merchantId }, select: { timezone: true } })
  if (!merchant) throw new AppError(httpStatus.NOT_FOUND, 'Merchant not found', 'MERCHANT_NOT_FOUND')
  return merchant.timezone
}

export const SubscriptionService = {
  async create(merchantId: string, actorUserId: string, input: any) {
    const [customer, plan, timeZone] = await Promise.all([
      prisma.customer.findFirst({ where: { id: input.customerId, merchantId, deletedAt: null } }),
      prisma.plan.findFirst({ where: { id: input.planId, merchantId, isActive: true }, include: { product: true } }),
      getMerchantTimezone(merchantId),
    ])
    if (!customer) throw new AppError(httpStatus.NOT_FOUND, 'Customer not found', 'CUSTOMER_NOT_FOUND')
    if (!plan || !plan.product.isActive) throw new AppError(httpStatus.NOT_FOUND, 'Active plan not found', 'PLAN_NOT_FOUND')
    const now = await getNow(merchantId)
    const startDate = input.startDate ? new Date(input.startDate) : now
    if (Number.isNaN(startDate.getTime())) throw new AppError(httpStatus.BAD_REQUEST, 'Invalid startDate', 'INVALID_START_DATE')
    const anchorDay = getLocalDay(startDate, timeZone)
    const trialDays = input.skipTrial ? 0 : plan.trialDays
    const trialEnd = trialDays > 0 ? addBillingInterval(startDate, 'DAY', trialDays, anchorDay, timeZone) : null
    const billingAnchorDay = trialEnd ? getLocalDay(trialEnd, timeZone) : anchorDay
    const periodEnd = trialEnd ?? addBillingInterval(startDate, plan.interval, plan.intervalCount, billingAnchorDay, timeZone)
    const status: SubscriptionStatus = trialEnd ? 'TRIALING' : 'ACTIVE'
    let issuedInvoiceId: string | null = null

    const created = await prisma.$transaction(async tx => {
      const subscription = await tx.subscription.create({ data: {
        merchantId, customerId: customer.id, planId: plan.id, status,
        amount: plan.amount, currency: plan.currency, interval: plan.interval, intervalCount: plan.intervalCount, setupFee: plan.setupFee,
        startDate, trialEnd, currentPeriodStart: startDate, currentPeriodEnd: periodEnd,
        billingAnchorDay, nextBillingAt: periodEnd,
      }, include: { customer: true, plan: true } })
      await tx.subscriptionEvent.create({ data: { merchantId, subscriptionId: subscription.id, type: 'CREATED', fromStatus: null, toStatus: status, occurredAt: now, meta: { startDate: startDate.toISOString(), skipTrial: input.skipTrial } } })
      if (trialEnd) {
        await tx.subscriptionEvent.create({ data: { merchantId, subscriptionId: subscription.id, type: 'TRIAL_STARTED', fromStatus: null, toStatus: 'TRIALING', occurredAt: now, meta: { trialEnd: trialEnd.toISOString() } } })
      } else {
        const inv = await InvoiceService.createInvoice(tx, {
          merchantId,
          subscriptionId: subscription.id,
          currency: plan.currency,
          periodStart: startDate,
          periodEnd,
          lines: buildSubscriptionInvoiceLines({
            planName: plan.name,
            periodStart: startDate,
            periodEnd,
            amount: plan.amount,
            setupFee: plan.setupFee,
            includeSetupFee: true,
            timeZone,
          }),
          now: startDate,
          actorUserId,
        })
        if (inv.created && inv.invoice.status === 'OPEN') {
          issuedInvoiceId = inv.invoice.id
        }
        await tx.subscriptionEvent.create({ data: { merchantId, subscriptionId: subscription.id, type: 'ACTIVATED', fromStatus: null, toStatus: 'ACTIVE', occurredAt: now, meta: { reason: 'No trial configured or trial skipped', invoiceId: inv.invoice.id } } })
      }
      await logActivity(tx, { merchantId, actorUserId, action: 'subscription.create', entityType: 'Subscription', entityId: subscription.id, after: subscription })
      return subscription
    })

    if (issuedInvoiceId) {
      await InvoiceService.sendBestEffort(merchantId, issuedInvoiceId)
    }

    return money.formatDeep(created)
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
    return { data: money.formatDeep(data), meta: paginationHelper.getMeta(pagination, total) }
  },
  async get(merchantId: string, id: string) {
    const subscription = await prisma.subscription.findFirst({ where: { id, merchantId }, include: { customer: true, plan: true, pendingPlan: true, events: { orderBy: { occurredAt: 'desc' } }, invoices: { orderBy: { createdAt: 'desc' } } } })
    if (!subscription) throw new AppError(httpStatus.NOT_FOUND, 'Subscription not found', 'SUBSCRIPTION_NOT_FOUND')
    return money.formatDeep(subscription)
  },
  async cancel(merchantId: string, actorUserId: string, id: string, input: any) {
    const before = await prisma.subscription.findFirst({ where: { id, merchantId } })
    if (!before) throw new AppError(httpStatus.NOT_FOUND, 'Subscription not found', 'SUBSCRIPTION_NOT_FOUND')
    if (['CANCELED','EXPIRED'].includes(before.status)) throw new AppError(httpStatus.CONFLICT, 'Subscription is already ended', 'SUBSCRIPTION_ALREADY_ENDED')
    if (before.status === 'PAUSED' && input.immediately !== true) throw new AppError(httpStatus.CONFLICT, 'A paused subscription can only be canceled immediately', 'INVALID_SUBSCRIPTION_STATE')
    const now = await getNow(merchantId)
    const result = await prisma.$transaction(async tx => {
      const immediately = input.immediately === true
      const updated = await tx.subscription.update({ where: { id }, data: immediately ? { status: 'CANCELED', canceledAt: now, cancelAtPeriodEnd: false, nextBillingAt: null, pendingPlanId: null, cancelReason: input.reason ?? null } : { cancelAtPeriodEnd: true, cancelReason: input.reason ?? null } })
      await tx.subscriptionEvent.create({ data: { merchantId, subscriptionId: id, type: immediately ? 'CANCELED' : 'CANCEL_SCHEDULED', fromStatus: before.status, toStatus: immediately ? 'CANCELED' : before.status, occurredAt: now, meta: { reason: input.reason ?? null, cancelAtPeriodEnd: !immediately } } })
      await logActivity(tx, { merchantId, actorUserId, action: immediately ? 'subscription.cancel' : 'subscription.cancel_scheduled', entityType: 'Subscription', entityId: id, before, after: updated })
      return updated
    })
    return money.formatDeep(result)
  },
  async pause(merchantId: string, actorUserId: string, id: string) {
    const before = await prisma.subscription.findFirst({ where: { id, merchantId } })
    if (!before) throw new AppError(httpStatus.NOT_FOUND, 'Subscription not found', 'SUBSCRIPTION_NOT_FOUND')
    if (!['ACTIVE','TRIALING'].includes(before.status)) throw new AppError(httpStatus.CONFLICT, 'Only active or trialing subscriptions can be paused', 'INVALID_SUBSCRIPTION_STATE')
    const now = await getNow(merchantId)
    const result = await prisma.$transaction(async tx => {
      const updated = await tx.subscription.update({ where: { id }, data: { status: 'PAUSED', pausedAt: now, nextBillingAt: null } })
      await tx.subscriptionEvent.create({ data: { merchantId, subscriptionId: id, type: 'PAUSED', fromStatus: before.status, toStatus: 'PAUSED', occurredAt: now } })
      await logActivity(tx, { merchantId, actorUserId, action: 'subscription.pause', entityType: 'Subscription', entityId: id, before, after: updated })
      return updated
    })
    return money.formatDeep(result)
  },
  async resume(merchantId: string, actorUserId: string, id: string) {
    const before = await prisma.subscription.findFirst({ where: { id, merchantId }, include: { plan: { select: { name: true } } } })
    if (!before) throw new AppError(httpStatus.NOT_FOUND, 'Subscription not found', 'SUBSCRIPTION_NOT_FOUND')
    if (before.status !== 'PAUSED') throw new AppError(httpStatus.CONFLICT, 'Only paused subscriptions can be resumed', 'INVALID_SUBSCRIPTION_STATE')
    const [now, timeZone] = await Promise.all([getNow(merchantId), getMerchantTimezone(merchantId)])
    const anchorDay = getLocalDay(now, timeZone)
    const periodEnd = addBillingInterval(now, before.interval, before.intervalCount, anchorDay, timeZone)
    let issuedInvoiceId: string | null = null

    const result = await prisma.$transaction(async tx => {
      const priorInvoices = await tx.invoice.count({
        where: { subscriptionId: id, merchantId, status: { not: 'VOID' } },
      })
      const updated = await tx.subscription.update({ where: { id }, data: { status: 'ACTIVE', pausedAt: null, currentPeriodStart: now, currentPeriodEnd: periodEnd, nextBillingAt: periodEnd, billingAnchorDay: anchorDay, trialEnd: null } })
      const inv = await InvoiceService.createInvoice(tx, {
        merchantId,
        subscriptionId: id,
        currency: before.currency,
        periodStart: now,
        periodEnd,
        lines: buildSubscriptionInvoiceLines({
          planName: before.plan.name,
          periodStart: now,
          periodEnd,
          amount: before.amount,
          setupFee: before.setupFee,
          includeSetupFee: priorInvoices === 0,
          timeZone,
        }),
        now,
        actorUserId,
      })
      if (inv.created && inv.invoice.status === 'OPEN') {
        issuedInvoiceId = inv.invoice.id
      }
      await tx.subscriptionEvent.create({ data: { merchantId, subscriptionId: id, type: 'RESUMED', fromStatus: 'PAUSED', toStatus: 'ACTIVE', occurredAt: now, meta: { newPeriodStart: now.toISOString(), newPeriodEnd: periodEnd.toISOString(), invoiceId: inv.invoice.id } } })
      await logActivity(tx, { merchantId, actorUserId, action: 'subscription.resume', entityType: 'Subscription', entityId: id, before, after: updated })
      return updated
    })

    if (issuedInvoiceId) {
      await InvoiceService.sendBestEffort(merchantId, issuedInvoiceId)
    }

    return money.formatDeep(result)
  },
  async changePlan(merchantId: string, actorUserId: string, id: string, input: { planId: string }) {
    const [before, targetPlan] = await Promise.all([
      prisma.subscription.findFirst({ where: { id, merchantId } }),
      prisma.plan.findFirst({ where: { id: input.planId, merchantId, isActive: true }, include: { product: true } }),
    ])
    if (!before) throw new AppError(httpStatus.NOT_FOUND, 'Subscription not found', 'SUBSCRIPTION_NOT_FOUND')
    if (['CANCELED', 'EXPIRED'].includes(before.status)) {
      throw new AppError(httpStatus.CONFLICT, 'Subscription is already ended', 'SUBSCRIPTION_ALREADY_ENDED')
    }
    if (before.status === 'PAUSED' || before.cancelAtPeriodEnd) {
      throw new AppError(
        httpStatus.CONFLICT,
        'Cannot schedule a plan change while paused or scheduled for cancellation',
        'INVALID_SUBSCRIPTION_STATE',
      )
    }
    if (!targetPlan || !targetPlan.product.isActive) {
      throw new AppError(httpStatus.NOT_FOUND, 'Active plan not found', 'PLAN_NOT_FOUND')
    }
    if (targetPlan.id === before.planId && before.pendingPlanId === null) {
      throw new AppError(httpStatus.CONFLICT, 'Subscription is already on this plan', 'SAME_PLAN')
    }

    const nextPendingPlanId = targetPlan.id === before.planId ? null : targetPlan.id
    const result = await prisma.$transaction(async tx => {
      const updated = await tx.subscription.update({
        where: { id },
        data: { pendingPlanId: nextPendingPlanId },
        include: { customer: true, plan: true, pendingPlan: true },
      })
      await logActivity(tx, {
        merchantId,
        actorUserId,
        action: 'subscription.change_plan_scheduled',
        entityType: 'Subscription',
        entityId: id,
        before,
        after: updated,
      })
      return updated
    })

    return money.formatDeep(result)
  },
}
