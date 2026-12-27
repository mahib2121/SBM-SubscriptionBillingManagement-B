import httpStatus from 'http-status'
import { Prisma } from '../../../generated/prisma/client'
import { AppError } from '../../errors/AppError'
import { prisma } from '../../lib/prisma'
import { logActivity } from '../../utils/activityLog'
import { getNow } from '../../utils/clock'
import { addBillingInterval, getLocalDay } from '../../utils/timezone'
import { buildSubscriptionInvoiceLines, InvoiceService } from '../invoice/invoice.service'
import type { IBillingRunSummary, ISimulationActionResult, ISimulationClockState } from './billing.interface'

const MAX_BILLING_PASSES = 24
const BATCH_SIZE = 100

const assertSandboxMerchant = async (merchantId: string) => {
  const merchant = await prisma.merchant.findFirst({
    where: { id: merchantId, deletedAt: null, isActive: true },
    select: {
      id: true,
      timezone: true,
      isSandbox: true,
      systemClock: { select: { simulatedNow: true } },
    },
  })
  if (!merchant) {
    throw new AppError(httpStatus.NOT_FOUND, 'Merchant not found', 'MERCHANT_NOT_FOUND')
  }
  if (!merchant.isSandbox) {
    throw new AppError(
      httpStatus.UNPROCESSABLE_ENTITY,
      'Simulation clock is only available for sandbox merchants',
      'SIMULATION_DISABLED',
    )
  }
  return merchant
}

const formatClockState = (simulatedNow: Date | null): ISimulationClockState => {
  const realNow = new Date()
  return {
    simulatedNow: (simulatedNow ?? realNow).toISOString(),
    realNow: realNow.toISOString(),
    isSimulated: simulatedNow !== null,
  }
}

/** Marks overdue invoices for a merchant at `now` and transitions affected subscriptions to PAST_DUE. */
const sweepOverdueForMerchant = async (
  merchantId: string,
  now: Date,
  actorUserId: string | null,
): Promise<{ overdue: number; pastDue: number }> => {
  return prisma.$transaction(async tx => {
    const overdueRows = await tx.invoice.updateManyAndReturn({
      where: {
        merchantId,
        status: { in: ['OPEN', 'PARTIALLY_PAID'] },
        dueDate: { lt: now },
      },
      data: { status: 'OVERDUE' },
      select: { id: true, subscriptionId: true },
    })

    if (overdueRows.length === 0) {
      return { overdue: 0, pastDue: 0 }
    }

    const subscriptionIds = [...new Set(overdueRows.map(r => r.subscriptionId))]
    let pastDueCount = 0

    for (const subId of subscriptionIds) {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "subscriptions"
        WHERE "id" = ${subId} AND "merchantId" = ${merchantId}
        FOR UPDATE
      `
      if (locked.length === 0) continue

      const before = await tx.subscription.findFirst({ where: { id: subId, merchantId } })
      if (!before || !['ACTIVE', 'TRIALING'].includes(before.status)) continue

      const updated = await tx.subscription.update({
        where: { id: subId },
        data: { status: 'PAST_DUE' },
      })
      await tx.subscriptionEvent.create({
        data: {
          merchantId,
          subscriptionId: subId,
          type: 'PAST_DUE',
          fromStatus: before.status,
          toStatus: 'PAST_DUE',
          occurredAt: now,
          meta: { overdueInvoiceIds: overdueRows.filter(r => r.subscriptionId === subId).map(r => r.id) },
        },
      })
      await logActivity(tx, {
        merchantId,
        actorUserId,
        action: 'subscription.past_due',
        entityType: 'Subscription',
        entityId: subId,
        before,
        after: updated,
      })
      pastDueCount += 1
    }

    return { overdue: overdueRows.length, pastDue: pastDueCount }
  })
}

/** Processes one due subscription inside its own row-locked transaction (`FOR UPDATE SKIP LOCKED`). */
const processOneDueSubscription = async (
  merchantId: string,
  timeZone: string,
  subscriptionId: string,
  now: Date,
  actorUserId: string | null,
): Promise<{
  processed: boolean
  renewed: boolean
  trialEnded: boolean
  canceledAtPeriodEnd: boolean
  createdInvoiceId: string | null
  invoiceCreated: boolean
}> => {
  return prisma.$transaction(async tx => {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "subscriptions"
      WHERE "id" = ${subscriptionId}
        AND "merchantId" = ${merchantId}
        AND "status" IN ('TRIALING', 'ACTIVE')
        AND "nextBillingAt" <= ${now}
      FOR UPDATE SKIP LOCKED
    `
    if (locked.length === 0) {
      return {
        processed: false,
        renewed: false,
        trialEnded: false,
        canceledAtPeriodEnd: false,
        createdInvoiceId: null,
        invoiceCreated: false,
      }
    }

    const sub = await tx.subscription.findFirstOrThrow({
      where: { id: subscriptionId, merchantId },
      include: {
        plan: true,
        pendingPlan: { include: { product: true } },
      },
    })

    const billingAt = sub.nextBillingAt ?? now

    // 1. Scheduled cancellation at period end
    if (sub.cancelAtPeriodEnd) {
      const updated = await tx.subscription.update({
        where: { id: sub.id },
        data: {
          status: 'CANCELED',
          canceledAt: billingAt,
          cancelAtPeriodEnd: false,
          nextBillingAt: null,
          pendingPlanId: null,
        },
      })
      await tx.subscriptionEvent.create({
        data: {
          merchantId,
          subscriptionId: sub.id,
          type: 'CANCELED',
          fromStatus: sub.status,
          toStatus: 'CANCELED',
          occurredAt: billingAt,
          meta: { reason: sub.cancelReason ?? 'Canceled at period end' },
        },
      })
      await logActivity(tx, {
        merchantId,
        actorUserId,
        action: 'subscription.canceled_at_period_end',
        entityType: 'Subscription',
        entityId: sub.id,
        before: sub,
        after: updated,
      })
      return {
        processed: true,
        renewed: false,
        trialEnded: false,
        canceledAtPeriodEnd: true,
        createdInvoiceId: null,
        invoiceCreated: false,
      }
    }

    // 2. Trial conversion or active period renewal
    const wasTrialing = sub.status === 'TRIALING'
    const applyPendingPlan = Boolean(
      sub.pendingPlan && sub.pendingPlan.isActive && sub.pendingPlan.product.isActive,
    )

    const effectivePlanId = applyPendingPlan ? sub.pendingPlan!.id : sub.planId
    const effectivePlanName = applyPendingPlan ? sub.pendingPlan!.name : sub.plan.name
    const effectiveAmount = applyPendingPlan ? sub.pendingPlan!.amount : sub.amount
    const effectiveCurrency = applyPendingPlan ? sub.pendingPlan!.currency : sub.currency
    const effectiveInterval = applyPendingPlan ? sub.pendingPlan!.interval : sub.interval
    const effectiveIntervalCount = applyPendingPlan ? sub.pendingPlan!.intervalCount : sub.intervalCount
    const effectiveAnchorDay =
      wasTrialing || (applyPendingPlan && sub.pendingPlan!.interval !== sub.interval)
        ? getLocalDay(billingAt, timeZone)
        : sub.billingAnchorDay

    const newPeriodStart = billingAt
    const newPeriodEnd = addBillingInterval(
      newPeriodStart,
      effectiveInterval,
      effectiveIntervalCount,
      effectiveAnchorDay,
      timeZone,
    )

    const priorNonVoidInvoices = await tx.invoice.count({
      where: { subscriptionId: sub.id, merchantId, status: { not: 'VOID' } },
    })

    const lines = buildSubscriptionInvoiceLines({
      planName: effectivePlanName,
      periodStart: newPeriodStart,
      periodEnd: newPeriodEnd,
      amount: new Prisma.Decimal(effectiveAmount),
      setupFee: sub.setupFee,
      includeSetupFee: priorNonVoidInvoices === 0,
      timeZone,
    })

    const invResult = await InvoiceService.createInvoice(tx, {
      merchantId,
      subscriptionId: sub.id,
      currency: effectiveCurrency,
      periodStart: newPeriodStart,
      periodEnd: newPeriodEnd,
      lines,
      now: billingAt,
      actorUserId,
    })

    const updated = await tx.subscription.update({
      where: { id: sub.id },
      data: {
        status: 'ACTIVE',
        planId: effectivePlanId,
        amount: effectiveAmount,
        currency: effectiveCurrency,
        interval: effectiveInterval,
        intervalCount: effectiveIntervalCount,
        billingAnchorDay: effectiveAnchorDay,
        pendingPlanId: null,
        currentPeriodStart: newPeriodStart,
        currentPeriodEnd: newPeriodEnd,
        nextBillingAt: newPeriodEnd,
      },
    })

    if (applyPendingPlan) {
      await tx.subscriptionEvent.create({
        data: {
          merchantId,
          subscriptionId: sub.id,
          type: 'PLAN_CHANGED',
          fromStatus: sub.status,
          toStatus: 'ACTIVE',
          occurredAt: billingAt,
          meta: { fromPlanId: sub.planId, toPlanId: effectivePlanId },
        },
      })
    }

    if (wasTrialing) {
      await tx.subscriptionEvent.create({
        data: {
          merchantId,
          subscriptionId: sub.id,
          type: 'TRIAL_ENDED',
          fromStatus: 'TRIALING',
          toStatus: 'ACTIVE',
          occurredAt: billingAt,
          meta: { invoiceId: invResult.invoice.id },
        },
      })
      await tx.subscriptionEvent.create({
        data: {
          merchantId,
          subscriptionId: sub.id,
          type: 'ACTIVATED',
          fromStatus: 'TRIALING',
          toStatus: 'ACTIVE',
          occurredAt: billingAt,
          meta: { invoiceId: invResult.invoice.id },
        },
      })
    } else {
      await tx.subscriptionEvent.create({
        data: {
          merchantId,
          subscriptionId: sub.id,
          type: 'RENEWED',
          fromStatus: 'ACTIVE',
          toStatus: 'ACTIVE',
          occurredAt: billingAt,
          meta: {
            invoiceId: invResult.invoice.id,
            periodStart: newPeriodStart.toISOString(),
            periodEnd: newPeriodEnd.toISOString(),
          },
        },
      })
    }

    await logActivity(tx, {
      merchantId,
      actorUserId,
      action: wasTrialing ? 'subscription.trial_ended' : 'subscription.renew',
      entityType: 'Subscription',
      entityId: sub.id,
      before: sub,
      after: updated,
    })

    return {
      processed: true,
      renewed: !wasTrialing,
      trialEnded: wasTrialing,
      canceledAtPeriodEnd: false,
      createdInvoiceId: invResult.created && invResult.invoice.status === 'OPEN' ? invResult.invoice.id : null,
      invoiceCreated: invResult.created,
    }
  })
}

/**
 * Runs the full billing and overdue cycle for one merchant as of `getNow(merchantId)`.
 * Used identically by the hourly pg-boss worker and the sandbox simulation endpoints.
 */
const runForMerchant = async (
  merchantId: string,
  actorUserId: string | null = null,
): Promise<IBillingRunSummary> => {
  const merchant = await prisma.merchant.findFirst({
    where: { id: merchantId, deletedAt: null, isActive: true },
    select: { id: true, timezone: true },
  })
  if (!merchant) {
    throw new AppError(httpStatus.NOT_FOUND, 'Merchant not found', 'MERCHANT_NOT_FOUND')
  }

  const now = await getNow(merchantId)
  const summary: IBillingRunSummary = {
    renewed: 0,
    trialsEnded: 0,
    invoicesCreated: 0,
    overdue: 0,
    pastDue: 0,
    canceledAtPeriodEnd: 0,
  }
  const invoicesToEmail: string[] = []

  // Sweep pre-existing overdue invoices first so unpaid subscriptions move to PAST_DUE before renewing.
  const initialOverdue = await sweepOverdueForMerchant(merchantId, now, actorUserId)
  summary.overdue += initialOverdue.overdue
  summary.pastDue += initialOverdue.pastDue

  for (let pass = 0; pass < MAX_BILLING_PASSES; pass += 1) {
    const candidates = await prisma.subscription.findMany({
      where: {
        merchantId,
        status: { in: ['TRIALING', 'ACTIVE'] },
        nextBillingAt: { lte: now },
      },
      orderBy: { nextBillingAt: 'asc' },
      take: BATCH_SIZE,
      select: { id: true },
    })

    if (candidates.length === 0) break

    let processedInPass = 0
    for (const candidate of candidates) {
      const outcome = await processOneDueSubscription(
        merchantId,
        merchant.timezone,
        candidate.id,
        now,
        actorUserId,
      )
      if (!outcome.processed) continue
      processedInPass += 1
      if (outcome.renewed) summary.renewed += 1
      if (outcome.trialEnded) summary.trialsEnded += 1
      if (outcome.canceledAtPeriodEnd) summary.canceledAtPeriodEnd += 1
      if (outcome.invoiceCreated) summary.invoicesCreated += 1
      if (outcome.createdInvoiceId) invoicesToEmail.push(outcome.createdInvoiceId)
    }

    const passOverdue = await sweepOverdueForMerchant(merchantId, now, actorUserId)
    summary.overdue += passOverdue.overdue
    summary.pastDue += passOverdue.pastDue

    if (processedInPass === 0) break
  }

  for (const invoiceId of invoicesToEmail) {
    await InvoiceService.sendBestEffort(merchantId, invoiceId)
  }

  return summary
}

/** Runs billing across all active merchants (called by the hourly pg-boss worker). */
const runForAllActiveMerchants = async () => {
  const merchants = await prisma.merchant.findMany({
    where: { isActive: true, deletedAt: null },
    select: { id: true },
  })
  const results: Record<string, IBillingRunSummary> = {}
  for (const m of merchants) {
    try {
      results[m.id] = await runForMerchant(m.id, null)
    } catch (err) {
      console.error(`[billing.worker] Billing sweep failed for merchant ${m.id}`, err)
    }
  }
  return results
}

const getClock = async (merchantId: string): Promise<ISimulationClockState> => {
  const merchant = await assertSandboxMerchant(merchantId)
  return formatClockState(merchant.systemClock?.simulatedNow ?? null)
}

const advanceClock = async (
  merchantId: string,
  actorUserId: string,
  advanceDays: number,
): Promise<ISimulationActionResult> => {
  const merchant = await assertSandboxMerchant(merchantId)
  const base = merchant.systemClock?.simulatedNow ?? new Date()
  const anchorDay = getLocalDay(base, merchant.timezone)
  const nextSimulated = addBillingInterval(base, 'DAY', advanceDays, anchorDay, merchant.timezone)

  await prisma.$transaction(async tx => {
    const upserted = await tx.systemClock.upsert({
      where: { merchantId },
      create: { merchantId, simulatedNow: nextSimulated },
      update: { simulatedNow: nextSimulated },
    })
    await logActivity(tx, {
      merchantId,
      actorUserId,
      action: 'simulation.advance_clock',
      entityType: 'SystemClock',
      entityId: upserted.id,
      before: merchant.systemClock ? { simulatedNow: merchant.systemClock.simulatedNow } : null,
      after: { simulatedNow: nextSimulated, advanceDays },
    })
  })

  const run = await runForMerchant(merchantId, actorUserId)
  return {
    clock: formatClockState(nextSimulated),
    run,
  }
}

const runSimulationBilling = async (
  merchantId: string,
  actorUserId: string,
): Promise<ISimulationActionResult> => {
  const merchant = await assertSandboxMerchant(merchantId)
  const run = await runForMerchant(merchantId, actorUserId)
  return {
    clock: formatClockState(merchant.systemClock?.simulatedNow ?? null),
    run,
  }
}

const resetClock = async (
  merchantId: string,
  actorUserId: string,
): Promise<ISimulationActionResult> => {
  const merchant = await assertSandboxMerchant(merchantId)

  await prisma.$transaction(async tx => {
    const existing = await tx.systemClock.findUnique({ where: { merchantId } })
    if (existing) {
      await tx.systemClock.delete({ where: { merchantId } })
      await logActivity(tx, {
        merchantId,
        actorUserId,
        action: 'simulation.reset_clock',
        entityType: 'SystemClock',
        entityId: existing.id,
        before: { simulatedNow: merchant.systemClock?.simulatedNow ?? existing.simulatedNow },
        after: null,
      })
    }
  })

  return {
    clock: formatClockState(null),
    run: null,
  }
}

export const BillingService = {
  runForMerchant,
  runForAllActiveMerchants,
  getClock,
  advanceClock,
  runSimulationBilling,
  resetClock,
}
