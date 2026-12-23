import crypto from 'crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import config from '../../src/app/config'
import { prisma } from '../../src/app/lib/prisma'
import { jwtUtils } from '../../src/app/utils/jwt'
import app from '../../src/app'
import { startServer } from '../helpers/httpServer'

// Business "now" for the merchant, set with the simulation clock: 23 Dec 2026, Dhaka time.
const NOW = new Date('2026-12-23T06:00:00Z')
const run = crypto.randomBytes(4).toString('hex')

let server: Awaited<ReturnType<typeof startServer>>
const ids = { user: '', merchant: '', other: '' }
let token = ''

const get = async (path: string, merchantId = ids.merchant) => {
    const res = await fetch(`${server.baseUrl}/api/v1${path}`, {
        headers: { authorization: `Bearer ${token}`, 'x-merchant-id': merchantId },
    })
    return { status: res.status, body: await res.json() }
}

beforeAll(async () => {
    const user = await prisma.user.create({ data: { email: `an-${run}@test.local`, name: 'Owner', passwordHash: 'x' } })
    const merchant = await prisma.merchant.create({
        data: { name: 'Analytics Co', slug: `an-${run}`, isSandbox: true, systemClock: { create: { simulatedNow: NOW } } },
    })
    const other = await prisma.merchant.create({ data: { name: 'Other Co', slug: `an-other-${run}` } })
    await prisma.membership.createMany({
        data: [
            { userId: user.id, merchantId: merchant.id, role: 'ADMIN' },
            { userId: user.id, merchantId: other.id, role: 'OWNER' },
        ],
    })
    Object.assign(ids, { user: user.id, merchant: merchant.id, other: other.id })
    token = jwtUtils.createToken({ userId: user.id, email: user.email, name: user.name, platformRole: 'USER' }, config.jwt_access_secret, '5m')

    const product = await prisma.product.create({ data: { merchantId: merchant.id, name: 'Software' } })
    const monthly = await prisma.plan.create({ data: { merchantId: merchant.id, productId: product.id, name: 'Monthly', amount: '2500' } })
    const customer = await prisma.customer.create({ data: { merchantId: merchant.id, name: 'Karim', email: `k-${run}@test.local` } })

    // Creates a subscription with the given history. Each step is [ISO date, event type, toStatus].
    const subscribe = async (
        opts: { amount: string; interval?: 'MONTH' | 'YEAR'; status: string; nextBillingAt?: string | null },
        history: [string, string, string][],
    ) => {
        const start = new Date(history[0][0])
        const sub = await prisma.subscription.create({
            data: {
                merchantId: merchant.id, customerId: customer.id, planId: monthly.id,
                status: opts.status as any, amount: opts.amount, currency: 'BDT',
                interval: opts.interval ?? 'MONTH', intervalCount: 1,
                startDate: start, currentPeriodStart: start, currentPeriodEnd: NOW, billingAnchorDay: 1,
                nextBillingAt: opts.nextBillingAt === undefined ? null : opts.nextBillingAt ? new Date(opts.nextBillingAt) : null,
            },
        })
        let from: string | null = null
        for (const [at, type, to] of history) {
            await prisma.subscriptionEvent.create({
                data: { merchantId: merchant.id, subscriptionId: sub.id, type: type as any, fromStatus: from as any, toStatus: to as any, occurredAt: new Date(at) },
            })
            from = to
        }
        return sub
    }

    // A: active since October, 2500/month, renews in 5 days.
    const a = await subscribe({ amount: '2500', status: 'ACTIVE', nextBillingAt: '2026-12-28T06:00:00Z' }, [['2026-10-05T06:00:00Z', 'CREATED', 'ACTIVE']])
    // B: yearly 12000 (1000/month) since November, renews in 2027 (outside 30 days).
    await subscribe({ amount: '12000', interval: 'YEAR', status: 'ACTIVE', nextBillingAt: '2027-11-10T06:00:00Z' }, [['2026-11-10T06:00:00Z', 'CREATED', 'ACTIVE']])
    // C: active in October, canceled on 3 Dec: churn in December.
    await subscribe({ amount: '500', status: 'CANCELED' }, [['2026-10-01T06:00:00Z', 'CREATED', 'ACTIVE'], ['2026-12-03T06:00:00Z', 'CANCELED', 'CANCELED']])
    // D: trial created in December, not in MRR, renews in 10 days.
    await subscribe({ amount: '2500', status: 'TRIALING', nextBillingAt: '2027-01-02T06:00:00Z' }, [['2026-12-20T06:00:00Z', 'CREATED', 'TRIALING']])

    // An overdue invoice on A, partly paid: 2875 - 875 = 2000 outstanding.
    await prisma.invoice.create({
        data: {
            merchantId: merchant.id, customerId: customer.id, subscriptionId: a.id, number: `T-${run}-1`, status: 'OVERDUE',
            periodStart: new Date('2026-11-05T06:00:00Z'), periodEnd: new Date('2026-12-05T06:00:00Z'),
            currency: 'BDT', subtotal: '2500', vatRate: '15', vatAmount: '375', total: '2875', amountPaid: '875',
            billToName: 'Karim', billToEmail: `k-${run}@test.local`, dueDate: new Date('2026-12-12T06:00:00Z'),
        },
    })

    server = await startServer(app)
})

afterAll(async () => {
    await server?.close()
    const merchantIds = [ids.merchant, ids.other].filter(Boolean)
    const where = { merchantId: { in: merchantIds } }
    await prisma.invoice.deleteMany({ where })
    await prisma.subscriptionEvent.deleteMany({ where })
    await prisma.subscription.deleteMany({ where })
    await prisma.customer.deleteMany({ where })
    await prisma.plan.deleteMany({ where })
    await prisma.product.deleteMany({ where })
    await prisma.membership.deleteMany({ where })
    await prisma.systemClock.deleteMany({ where })
    await prisma.merchant.deleteMany({ where: { id: { in: merchantIds } } })
    await prisma.user.deleteMany({ where: { id: ids.user } })
    await prisma.$disconnect()
})

describe('analytics', () => {
    it('summary uses the simulation clock and returns money as strings', async () => {
        const res = await get('/analytics/summary')
        expect(res.status).toBe(200)
        expect(res.body.data).toMatchObject({
            asOf: NOW.toISOString(),
            currency: 'BDT',
            mrr: '3500.00', // 2500 + 12000 / 12
            arr: '42000.00',
            activeSubscriptions: 2,
            trialing: 1,
            pastDue: 0,
            newThisMonth: 1,
            canceledThisMonth: 1,
            renewalsNext30Days: 2,
            overdueInvoices: 1,
            overdueAmount: '2000.00',
        })
    })

    it('mrr rebuilds each month from the event history', async () => {
        const res = await get('/analytics/mrr?months=4')
        expect(res.status).toBe(200)
        expect(res.body.data.months).toEqual([
            { month: '2026-09', mrr: '0.00', activeSubscriptions: 0 },
            { month: '2026-10', mrr: '3000.00', activeSubscriptions: 2 },
            { month: '2026-11', mrr: '4000.00', activeSubscriptions: 3 },
            { month: '2026-12', mrr: '3500.00', activeSubscriptions: 2 },
        ])
    })

    it('churn counts subscriptions that left in each month', async () => {
        const res = await get('/analytics/churn?months=2')
        expect(res.status).toBe(200)
        expect(res.body.data.months).toEqual([
            { month: '2026-11', startingSubscriptions: 2, newSubscriptions: 1, cancellations: 0, churned: 0, churnRate: '0.00', churnedMrr: '0.00' },
            { month: '2026-12', startingSubscriptions: 3, newSubscriptions: 1, cancellations: 1, churned: 1, churnRate: '33.33', churnedMrr: '500.00' },
        ])
    })

    it('renewals lists what bills in the window, soonest first', async () => {
        const res = await get('/analytics/renewals?days=30')
        expect(res.status).toBe(200)
        expect(res.body.meta.total).toBe(2)
        expect(res.body.data.map((s: { nextBillingAt: string }) => s.nextBillingAt)).toEqual(['2026-12-28T06:00:00.000Z', '2027-01-02T06:00:00.000Z'])
        expect(res.body.data[0]).toMatchObject({ amount: '2500.00', customer: { name: 'Karim' }, plan: { name: 'Monthly' } })
    })

    it("shows nothing of another merchant's data", async () => {
        const res = await get('/analytics/summary', ids.other)
        expect(res.body.data).toMatchObject({ mrr: '0.00', activeSubscriptions: 0, overdueAmount: '0.00', renewalsNext30Days: 0 })
    })

    it('rejects bad query values', async () => {
        expect((await get('/analytics/mrr?months=25')).status).toBe(400)
        expect((await get('/analytics/renewals?days=0')).status).toBe(400)
    })
})
