import { prisma } from '../../lib/prisma'
import { getNow } from '../../utils/clock'

export type TAlertCategory = 'urgent' | 'upcoming' | 'activity' | 'team'

export interface IDashboardAlert {
  id: string
  category: TAlertCategory
  title: string
  description: string
  /** Relative text such as "due in 3 days" or "2h ago". */
  time: string
  createdAt: Date
  href: string | null
}

const DAY_MS = 86_400_000
const MAX_ALERTS = 15

const money = (value: { toFixed: (n: number) => string }, currency: string) =>
  `${currency.trim()} ${Number(value.toFixed(2)).toLocaleString('en-US', { minimumFractionDigits: 2 })}`

const inDays = (target: Date, now: Date): string => {
  const days = Math.ceil((target.getTime() - now.getTime()) / DAY_MS)
  if (days <= 0) return 'today'
  return days === 1 ? 'in 1 day' : `in ${days} days`
}

const ago = (date: Date, now: Date): string => {
  const mins = Math.max(0, Math.floor((now.getTime() - date.getTime()) / 60_000))
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  return `${days}d ago`
}

const str = (value: unknown): string | null => (typeof value === 'string' && value ? value : null)

type TActivityRow = {
  id: string
  action: string
  entityType: string
  entityId: string
  after: unknown
  createdAt: Date
  actor: { name: string } | null
}

/** Turns one ActivityLog row into a friendly alert, or null when it is not worth showing. */
const activityToAlert = (row: TActivityRow, now: Date, isOwner: boolean): IDashboardAlert | null => {
  const after = (row.after && typeof row.after === 'object' ? row.after : {}) as Record<string, unknown>
  const base = { id: `activity:${row.id}`, createdAt: row.createdAt, time: ago(row.createdAt, now) }

  switch (row.action) {
    case 'payment.record_manual': {
      const amount = str(after.amount)
      const currency = str(after.currency) ?? 'BDT'
      const method = str(after.method)?.replace('_', ' ').toLowerCase()
      return {
        ...base,
        category: 'activity',
        title: 'Payment received',
        description: `${amount ? `${currency} ${amount}` : 'A payment'} recorded${method ? ` via ${method}` : ''}.`,
        href: '/payments',
      }
    }
    case 'customer.create':
      return {
        ...base,
        category: 'activity',
        title: 'New customer added',
        description: `${str(after.company) ?? str(after.name) ?? 'A new customer'} was added.`,
        href: `/customers/${row.entityId}`,
      }
    case 'subscription.create':
      return {
        ...base,
        category: 'activity',
        title: 'New subscription',
        description: 'A customer started a new subscription.',
        href: `/subscriptions/${row.entityId}`,
      }
    case 'subscription.past_due':
      return {
        ...base,
        category: 'urgent',
        title: 'Subscription past due',
        description: 'A subscription moved to past due because an invoice is unpaid.',
        href: `/subscriptions/${row.entityId}`,
      }
    case 'subscription.cancel':
    case 'subscription.canceled_at_period_end':
      return {
        ...base,
        category: 'activity',
        title: 'Subscription canceled',
        description: 'A subscription was canceled.',
        href: `/subscriptions/${row.entityId}`,
      }
    case 'invoice.void':
      return {
        ...base,
        category: 'activity',
        title: 'Invoice voided',
        description: 'An invoice was marked void.',
        href: `/invoices/${row.entityId}`,
      }
    case 'member.accept_invitation':
      return isOwner
        ? {
            ...base,
            category: 'team',
            title: 'Team update',
            description: `${row.actor?.name ?? 'Someone'} joined the team.`,
            href: '/settings/team',
          }
        : null
    default:
      return null
  }
}

/**
 * Builds the bell-menu feed from live tables. Nothing is stored, so there is no
 * migration and no cron job. "Now" follows the simulation clock for sandbox merchants.
 */
export const getDashboardAlerts = async (
  merchantId: string,
  role: 'OWNER' | 'ADMIN',
): Promise<IDashboardAlert[]> => {
  const now = await getNow(merchantId)
  const isOwner = role === 'OWNER'
  const in5 = new Date(now.getTime() + 5 * DAY_MS)
  const in3 = new Date(now.getTime() + 3 * DAY_MS)

  const [invoices, trials, renewals, invites, logs] = await Promise.all([
    prisma.invoice.findMany({
      where: {
        merchantId,
        OR: [
          { status: 'OVERDUE' },
          { status: { in: ['OPEN', 'PARTIALLY_PAID'] }, dueDate: { lte: in5 } },
        ],
      },
      orderBy: { dueDate: 'asc' },
      take: 8,
      select: {
        id: true, number: true, status: true, currency: true, total: true,
        amountPaid: true, dueDate: true, billToName: true, billToCompany: true, createdAt: true,
      },
    }),
    prisma.subscription.findMany({
      where: { merchantId, status: 'TRIALING', trialEnd: { gte: now, lte: in5 } },
      orderBy: { trialEnd: 'asc' },
      take: 5,
      select: { id: true, trialEnd: true, createdAt: true, customer: { select: { name: true, company: true } } },
    }),
    prisma.subscription.findMany({
      where: {
        merchantId, status: 'ACTIVE', cancelAtPeriodEnd: false,
        nextBillingAt: { gte: now, lte: in3 },
      },
      orderBy: { nextBillingAt: 'asc' },
      take: 5,
      select: {
        id: true, nextBillingAt: true, createdAt: true,
        customer: { select: { name: true, company: true } },
        plan: { select: { name: true } },
      },
    }),
    isOwner
      ? prisma.invitation.findMany({
          where: { merchantId, status: 'PENDING', expiresAt: { gt: now } },
          orderBy: { createdAt: 'desc' },
          take: 3,
          select: { id: true, email: true, role: true, createdAt: true },
        })
      : Promise.resolve([]),
    prisma.activityLog.findMany({
      where: { merchantId },
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: {
        id: true, action: true, entityType: true, entityId: true, after: true, createdAt: true,
        actor: { select: { name: true } },
      },
    }),
  ])

  const alerts: IDashboardAlert[] = []

  for (const inv of invoices) {
    const who = inv.billToCompany ?? inv.billToName
    const due = money(inv.total.sub(inv.amountPaid), inv.currency)
    if (inv.status === 'OVERDUE') {
      alerts.push({
        id: `overdue:${inv.id}`, category: 'urgent', title: 'Invoice overdue',
        description: `${inv.number} for ${who} (${due}) is overdue.`,
        time: ago(inv.dueDate, now), createdAt: inv.dueDate, href: `/invoices/${inv.id}`,
      })
    } else {
      alerts.push({
        id: `due_soon:${inv.id}`, category: 'upcoming', title: 'Payment due soon',
        description: `${inv.number} (${due}) for ${who} is due ${inDays(inv.dueDate, now)}.`,
        time: inDays(inv.dueDate, now), createdAt: inv.createdAt, href: `/invoices/${inv.id}`,
      })
    }
  }

  for (const sub of trials) {
    if (!sub.trialEnd) continue
    alerts.push({
      id: `trial_end:${sub.id}`, category: 'upcoming', title: 'Trial ending soon',
      description: `Free trial for ${sub.customer.company ?? sub.customer.name} ends ${inDays(sub.trialEnd, now)}.`,
      time: inDays(sub.trialEnd, now), createdAt: sub.createdAt, href: `/subscriptions/${sub.id}`,
    })
  }

  for (const sub of renewals) {
    if (!sub.nextBillingAt) continue
    alerts.push({
      id: `renewal:${sub.id}`, category: 'upcoming', title: 'Renewal approaching',
      description: `${sub.customer.company ?? sub.customer.name} renews ${sub.plan.name} ${inDays(sub.nextBillingAt, now)}.`,
      time: inDays(sub.nextBillingAt, now), createdAt: sub.createdAt, href: `/subscriptions/${sub.id}`,
    })
  }

  for (const invite of invites) {
    alerts.push({
      id: `invite:${invite.id}`, category: 'team', title: 'Pending team invite',
      description: `Invitation to ${invite.email} (${invite.role.toLowerCase()}) is awaiting acceptance.`,
      time: ago(invite.createdAt, now), createdAt: invite.createdAt, href: '/settings/team',
    })
  }

  for (const row of logs) {
    const alert = activityToAlert(row, now, isOwner)
    if (alert) alerts.push(alert)
  }

  const rank: Record<TAlertCategory, number> = { urgent: 0, upcoming: 1, activity: 2, team: 2 }
  return alerts
    .sort((a, b) => rank[a.category] - rank[b.category] || b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, MAX_ALERTS)
}
