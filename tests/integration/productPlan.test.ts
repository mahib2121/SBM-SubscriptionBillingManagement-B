import crypto from 'crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import config from '../../src/app/config'
import { prisma } from '../../src/app/lib/prisma'
import { jwtUtils } from '../../src/app/utils/jwt'
import app from '../../src/app'
import { startServer } from '../helpers/httpServer'

const run = crypto.randomBytes(4).toString('hex')

let server: Awaited<ReturnType<typeof startServer>>
const ids = { owner: '', admin: '', merchantA: '', merchantB: '' }
let ownerToken = ''
let adminToken = ''

const tokenFor = (user: { id: string; email: string; name: string }) =>
    jwtUtils.createToken({ userId: user.id, email: user.email, name: user.name, platformRole: 'USER' }, config.jwt_access_secret, '5m')

const call = async (method: string, path: string, token: string, merchantId: string, body?: unknown) => {
    const res = await fetch(`${server.baseUrl}/api/v1${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, 'x-merchant-id': merchantId, 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: res.status, body: await res.json() }
}

beforeAll(async () => {
    const owner = await prisma.user.create({ data: { email: `pp-owner-${run}@test.local`, name: 'Owner', passwordHash: 'x' } })
    const admin = await prisma.user.create({ data: { email: `pp-admin-${run}@test.local`, name: 'Admin', passwordHash: 'x' } })
    const merchantA = await prisma.merchant.create({ data: { name: 'Merchant A', slug: `pp-a-${run}` } })
    const merchantB = await prisma.merchant.create({ data: { name: 'Merchant B', slug: `pp-b-${run}` } })
    await prisma.membership.createMany({
        data: [
            { userId: owner.id, merchantId: merchantA.id, role: 'OWNER' },
            { userId: admin.id, merchantId: merchantA.id, role: 'ADMIN' },
            { userId: owner.id, merchantId: merchantB.id, role: 'OWNER' },
        ],
    })
    Object.assign(ids, { owner: owner.id, admin: admin.id, merchantA: merchantA.id, merchantB: merchantB.id })
    ownerToken = tokenFor(owner)
    adminToken = tokenFor(admin)
    server = await startServer(app)
})

afterAll(async () => {
    await server?.close()
    const merchantIds = [ids.merchantA, ids.merchantB].filter(Boolean)
    await prisma.activityLog.deleteMany({ where: { merchantId: { in: merchantIds } } })
    await prisma.plan.deleteMany({ where: { merchantId: { in: merchantIds } } })
    await prisma.product.deleteMany({ where: { merchantId: { in: merchantIds } } })
    await prisma.membership.deleteMany({ where: { merchantId: { in: merchantIds } } })
    await prisma.merchant.deleteMany({ where: { id: { in: merchantIds } } })
    await prisma.user.deleteMany({ where: { id: { in: [ids.owner, ids.admin].filter(Boolean) } } })
    await prisma.$disconnect()
})

describe('products and plans', () => {
    let productId = ''
    let planId = ''

    it('creates a product (ADMIN allowed) and logs it', async () => {
        const res = await call('POST', '/products', adminToken, ids.merchantA, { name: 'Accounting Software' })
        expect(res.status).toBe(201)
        productId = res.body.data.id
        expect(res.body.data).toMatchObject({ name: 'Accounting Software', isActive: true, merchantId: ids.merchantA })
        const log = await prisma.activityLog.findFirst({ where: { merchantId: ids.merchantA, action: 'product.create', entityId: productId } })
        expect(log?.actorUserId).toBe(ids.admin)
    })

    it('ignores a merchantId in the body', async () => {
        const res = await call('POST', '/products', ownerToken, ids.merchantA, { name: 'Sneaky', merchantId: ids.merchantB })
        expect(res.status).toBe(201)
        expect(res.body.data.merchantId).toBe(ids.merchantA)
    })

    it('creates a plan with money as two-decimal strings and the merchant currency by default', async () => {
        const res = await call('POST', '/plans', ownerToken, ids.merchantA, { productId, name: 'Pro Monthly', amount: 2500, trialDays: 14 })
        expect(res.status).toBe(201)
        planId = res.body.data.id
        expect(res.body.data).toMatchObject({ amount: '2500.00', setupFee: '0.00', currency: 'BDT', interval: 'MONTH', intervalCount: 1, trialDays: 14, isActive: true })
        expect(await prisma.activityLog.count({ where: { action: 'plan.create', entityId: planId } })).toBe(1)
    })

    it("returns 404 when the plan's product belongs to another merchant", async () => {
        const res = await call('POST', '/plans', ownerToken, ids.merchantB, { productId, name: 'Stolen', amount: 100 })
        expect(res.status).toBe(404)
        expect(res.body.code).toBe('PRODUCT_NOT_FOUND')
    })

    it('hides products and plans from other merchants', async () => {
        expect((await call('GET', `/products/${productId}`, ownerToken, ids.merchantB)).status).toBe(404)
        expect((await call('GET', `/plans/${planId}`, ownerToken, ids.merchantB)).status).toBe(404)
        expect((await call('PATCH', `/plans/${planId}`, ownerToken, ids.merchantB, { name: 'x' })).status).toBe(404)
        expect((await call('POST', `/plans/${planId}/archive`, ownerToken, ids.merchantB)).status).toBe(404)
        expect((await call('DELETE', `/products/${productId}`, ownerToken, ids.merchantB)).status).toBe(404)
        const list = await call('GET', '/plans', ownerToken, ids.merchantB)
        expect(list.body.meta.total).toBe(0)
    })

    it('lists and filters', async () => {
        const products = await call('GET', '/products?search=accounting', ownerToken, ids.merchantA)
        expect(products.status).toBe(200)
        expect(products.body.data.map((p: { id: string }) => p.id)).toEqual([productId])
        const plans = await call('GET', `/plans?productId=${productId}&status=active`, ownerToken, ids.merchantA)
        expect(plans.body.meta).toMatchObject({ page: 1, limit: 20, total: 1 })
        expect(plans.body.data[0]).toMatchObject({ id: planId, amount: '2500.00', product: { id: productId } })
    })

    it('gets a product with its plans and a plan with its active subscription count', async () => {
        const product = await call('GET', `/products/${productId}`, ownerToken, ids.merchantA)
        expect(product.body.data.plans[0]).toMatchObject({ id: planId, amount: '2500.00' })
        const plan = await call('GET', `/plans/${planId}`, ownerToken, ids.merchantA)
        expect(plan.body.data).toMatchObject({ id: planId, activeSubscriptions: 0 })
    })

    it('updates price fields but refuses billing-shape fields', async () => {
        const ok = await call('PATCH', `/plans/${planId}`, ownerToken, ids.merchantA, { amount: '3000.5', name: 'Pro' })
        expect(ok.status).toBe(200)
        expect(ok.body.data).toMatchObject({ amount: '3000.50', name: 'Pro' })
        const bad = await call('PATCH', `/plans/${planId}`, ownerToken, ids.merchantA, { interval: 'YEAR' })
        expect(bad.status).toBe(400)
        const log = await prisma.activityLog.findFirst({ where: { action: 'plan.update', entityId: planId } })
        expect(log?.before).toMatchObject({ amount: '2500' })
    })

    it('archives a plan once', async () => {
        const otherPlan = await call('POST', '/plans', ownerToken, ids.merchantA, { productId, name: 'Yearly', amount: '25000', interval: 'YEAR' })
        const first = await call('POST', `/plans/${otherPlan.body.data.id}/archive`, ownerToken, ids.merchantA)
        expect(first.status).toBe(200)
        expect(first.body.data.isActive).toBe(false)
        const second = await call('POST', `/plans/${otherPlan.body.data.id}/archive`, ownerToken, ids.merchantA)
        expect(second.status).toBe(409)
        expect(second.body.code).toBe('PLAN_ALREADY_ARCHIVED')
    })

    it('archiving a product archives its plans; new plans on it are refused', async () => {
        const res = await call('DELETE', `/products/${productId}`, ownerToken, ids.merchantA)
        expect(res.status).toBe(200)
        expect(res.body.data).toMatchObject({ isActive: false, archivedPlanIds: [planId] })
        expect((await prisma.plan.findUnique({ where: { id: planId } }))?.isActive).toBe(false)

        const again = await call('DELETE', `/products/${productId}`, ownerToken, ids.merchantA)
        expect(again.status).toBe(409)
        expect(again.body.code).toBe('PRODUCT_ALREADY_ARCHIVED')

        const plan = await call('POST', '/plans', ownerToken, ids.merchantA, { productId, name: 'Late', amount: 10 })
        expect(plan.status).toBe(422)
        expect(plan.body.code).toBe('PRODUCT_INACTIVE')

        const archived = await call('GET', '/products?status=archived', ownerToken, ids.merchantA)
        expect(archived.body.data.map((p: { id: string }) => p.id)).toContain(productId)
    })
})
