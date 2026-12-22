import crypto from 'crypto'
import express, { Request, Response } from 'express'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import config from '../../src/app/config'
import { prisma } from '../../src/app/lib/prisma'
import { tenantPrisma } from '../../src/app/lib/tenantPrisma'
import { auth } from '../../src/app/middleware/checkAuth'
import { checkRole } from '../../src/app/middleware/checkRole'
import { checkTenant } from '../../src/app/middleware/checkTenant'
import { globalErrorHandler } from '../../src/app/middleware/globalErrorHandler'
import { jwtUtils } from '../../src/app/utils/jwt'
import { startServer } from '../helpers/httpServer'

const run = crypto.randomBytes(4).toString('hex')

const app = express()
app.get('/probe', auth(), checkTenant, (req: Request, res: Response) => res.json(req.tenant))
app.get('/owner-only', auth(), checkTenant, checkRole('OWNER'), (_req: Request, res: Response) => res.json({ ok: true }))
app.use(globalErrorHandler)

let server: Awaited<ReturnType<typeof startServer>>
const ids = { userA: '', userB: '', merchantA: '', merchantB: '', merchantInactive: '' }
let tokenA = ''
let tokenB = ''

const tokenFor = (user: { id: string; email: string; name: string }) =>
    jwtUtils.createToken({ userId: user.id, email: user.email, name: user.name, platformRole: 'USER' }, config.jwt_access_secret, '5m')

const get = (path: string, token: string, merchantId?: string) =>
    fetch(`${server.baseUrl}${path}`, {
        headers: { authorization: `Bearer ${token}`, ...(merchantId ? { 'x-merchant-id': merchantId } : {}) },
    })

beforeAll(async () => {
    const userA = await prisma.user.create({ data: { email: `a-${run}@test.local`, name: 'User A', passwordHash: 'x' } })
    const userB = await prisma.user.create({ data: { email: `b-${run}@test.local`, name: 'User B', passwordHash: 'x' } })
    const merchantA = await prisma.merchant.create({ data: { name: 'Merchant A', slug: `merchant-a-${run}` } })
    const merchantB = await prisma.merchant.create({ data: { name: 'Merchant B', slug: `merchant-b-${run}` } })
    const merchantInactive = await prisma.merchant.create({ data: { name: 'Closed', slug: `closed-${run}`, isActive: false } })

    await prisma.membership.createMany({
        data: [
            { userId: userA.id, merchantId: merchantA.id, role: 'OWNER' },
            { userId: userB.id, merchantId: merchantB.id, role: 'ADMIN' },
            { userId: userA.id, merchantId: merchantInactive.id, role: 'OWNER' },
        ],
    })

    Object.assign(ids, {
        userA: userA.id,
        userB: userB.id,
        merchantA: merchantA.id,
        merchantB: merchantB.id,
        merchantInactive: merchantInactive.id,
    })
    tokenA = tokenFor(userA)
    tokenB = tokenFor(userB)
    server = await startServer(app)
})

afterAll(async () => {
    await server?.close()
    const merchantIds = [ids.merchantA, ids.merchantB, ids.merchantInactive].filter(Boolean)
    await prisma.product.deleteMany({ where: { merchantId: { in: merchantIds } } })
    await prisma.membership.deleteMany({ where: { merchantId: { in: merchantIds } } })
    await prisma.merchant.deleteMany({ where: { id: { in: merchantIds } } })
    await prisma.user.deleteMany({ where: { id: { in: [ids.userA, ids.userB].filter(Boolean) } } })
    await prisma.$disconnect()
})

describe('checkTenant', () => {
    it('lets a member act on their own merchant and puts merchantId and role on the request', async () => {
        const res = await get('/probe', tokenA, ids.merchantA)
        expect(res.status).toBe(200)
        expect(await res.json()).toEqual({ merchantId: ids.merchantA, role: 'OWNER' })
    })

    it("returns 403 when a user of merchant A sends merchant B's id", async () => {
        const res = await get('/probe', tokenA, ids.merchantB)
        expect(res.status).toBe(403)
        expect(await res.json()).toMatchObject({ success: false, code: 'MERCHANT_ACCESS_DENIED' })
    })

    it('returns 403 for an unknown merchant id', async () => {
        const res = await get('/probe', tokenA, 'does-not-exist')
        expect(res.status).toBe(403)
    })

    it('returns 403 when the merchant is inactive, even for its owner', async () => {
        const res = await get('/probe', tokenA, ids.merchantInactive)
        expect(res.status).toBe(403)
    })

    it('returns 400 when the header is missing', async () => {
        const res = await get('/probe', tokenA)
        expect(res.status).toBe(400)
        expect(await res.json()).toMatchObject({ code: 'MERCHANT_ID_REQUIRED' })
    })

    it('returns 401 without a token', async () => {
        const res = await fetch(`${server.baseUrl}/probe`, { headers: { 'x-merchant-id': ids.merchantA } })
        expect(res.status).toBe(401)
    })
})

describe('checkRole', () => {
    it('allows an OWNER', async () => {
        expect((await get('/owner-only', tokenA, ids.merchantA)).status).toBe(200)
    })

    it('returns 403 for an ADMIN on an OWNER-only route', async () => {
        const res = await get('/owner-only', tokenB, ids.merchantB)
        expect(res.status).toBe(403)
        expect(await res.json()).toMatchObject({ code: 'INSUFFICIENT_ROLE' })
    })
})

describe('tenantPrisma', () => {
    it('adds merchantId to creates and scopes reads to the merchant', async () => {
        const dbA = tenantPrisma(ids.merchantA)
        const dbB = tenantPrisma(ids.merchantB)

        const product = await dbA.product.create({ data: { name: 'Scoped product' } as any })
        expect(product.merchantId).toBe(ids.merchantA)

        expect(await dbA.product.findUnique({ where: { id: product.id } })).not.toBeNull()
        expect(await dbB.product.findUnique({ where: { id: product.id } })).toBeNull()
        expect(await dbB.product.findMany({ where: { name: 'Scoped product' } })).toEqual([])
        expect(await dbB.product.count()).toBe(0)

        const { count } = await dbB.product.updateMany({ where: { id: product.id }, data: { name: 'hijacked' } })
        expect(count).toBe(0)
    })

    it("refuses writes that name another merchant's id", async () => {
        const dbA = tenantPrisma(ids.merchantA)
        await expect(dbA.product.create({ data: { name: 'x', merchantId: ids.merchantB } })).rejects.toThrow(/Tenant scope violation/)
        await expect(dbA.product.findMany({ where: { merchantId: ids.merchantB } })).rejects.toThrow(/Tenant scope violation/)
    })
})
