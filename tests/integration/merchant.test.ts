import crypto from 'crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import app from '../../src/app'
import config from '../../src/app/config'
import { prisma } from '../../src/app/lib/prisma'
import { jwtUtils } from '../../src/app/utils/jwt'
import { startServer } from '../helpers/httpServer'

const run = crypto.randomBytes(4).toString('hex')

let server: Awaited<ReturnType<typeof startServer>>
const ids = { owner: '', admin: '', merchantA: '', merchantB: '' }
let ownerToken = ''
let adminToken = ''

const tokenFor = (user: { id: string; email: string; name: string }) =>
  jwtUtils.createToken(
    { userId: user.id, email: user.email, name: user.name, platformRole: 'USER' },
    config.jwt_access_secret,
    '5m',
  )

const getMerchant = (token: string, merchantId?: string) =>
  fetch(`${server.baseUrl}/api/v1/merchant`, {
    headers: {
      authorization: `Bearer ${token}`,
      ...(merchantId ? { 'x-merchant-id': merchantId } : {}),
    },
  })

const patchMerchant = (body: unknown, token?: string, merchantId?: string) =>
  fetch(`${server.baseUrl}/api/v1/merchant`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(merchantId ? { 'x-merchant-id': merchantId } : {}),
    },
    body: JSON.stringify(body),
  })

beforeAll(async () => {
  const owner = await prisma.user.create({
    data: { email: `owner-${run}@test.local`, name: 'Owner User', passwordHash: 'x' },
  })
  const admin = await prisma.user.create({
    data: { email: `admin-${run}@test.local`, name: 'Admin User', passwordHash: 'x' },
  })
  const merchantA = await prisma.merchant.create({
    data: {
      name: 'Merchant A',
      slug: `mer-get-a-${run}`,
      email: 'billing@merchanta.test',
      defaultCurrency: 'BDT',
      timezone: 'Asia/Dhaka',
      vatRate: '15.00',
      invoicePrefix: 'MERA',
    },
  })
  const merchantB = await prisma.merchant.create({
    data: {
      name: 'Merchant B',
      slug: `mer-get-b-${run}`,
    },
  })

  await prisma.membership.createMany({
    data: [
      { userId: owner.id, merchantId: merchantA.id, role: 'OWNER' },
      { userId: admin.id, merchantId: merchantA.id, role: 'ADMIN' },
    ],
  })

  Object.assign(ids, {
    owner: owner.id,
    admin: admin.id,
    merchantA: merchantA.id,
    merchantB: merchantB.id,
  })
  ownerToken = tokenFor(owner)
  adminToken = tokenFor(admin)
  server = await startServer(app)
})

afterAll(async () => {
  await server?.close()
  const merchantIds = [ids.merchantA, ids.merchantB].filter(Boolean)
  await prisma.activityLog.deleteMany({ where: { merchantId: { in: merchantIds } } })
  await prisma.membership.deleteMany({ where: { merchantId: { in: merchantIds } } })
  await prisma.merchant.deleteMany({ where: { id: { in: merchantIds } } })
  await prisma.user.deleteMany({ where: { id: { in: [ids.owner, ids.admin].filter(Boolean) } } })
  await prisma.$disconnect()
})

describe('GET /api/v1/merchant', () => {
  it('returns merchant details with formatted vatRate for an OWNER', async () => {
    const res = await getMerchant(ownerToken, ids.merchantA)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toMatchObject({
      success: true,
      statusCode: 200,
      message: 'Merchant retrieved successfully',
      data: {
        id: ids.merchantA,
        name: 'Merchant A',
        slug: `mer-get-a-${run}`,
        email: 'billing@merchanta.test',
        defaultCurrency: 'BDT',
        timezone: 'Asia/Dhaka',
        vatRate: '15.00',
        invoicePrefix: 'MERA',
        invoiceDueDays: 7,
        isSandbox: true,
        isActive: true,
      },
    })
    expect(body.data).not.toHaveProperty('deletedAt')
  })

  it('allows an ADMIN member to read their merchant settings', async () => {
    const res = await getMerchant(adminToken, ids.merchantA)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.data.id).toBe(ids.merchantA)
  })

  it('returns 403 when trying to read another merchant', async () => {
    const res = await getMerchant(ownerToken, ids.merchantB)
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ success: false, code: 'MERCHANT_ACCESS_DENIED' })
  })

  it('returns 400 when X-Merchant-Id header is missing', async () => {
    const res = await getMerchant(ownerToken)
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ success: false, code: 'MERCHANT_ID_REQUIRED' })
  })

  it('returns 401 when unauthenticated', async () => {
    const res = await fetch(`${server.baseUrl}/api/v1/merchant`, {
      headers: { 'x-merchant-id': ids.merchantA },
    })
    expect(res.status).toBe(401)
  })
})

describe('PATCH /api/v1/merchant', () => {
  it('allows an OWNER to update settings, formats vatRate, and writes ActivityLog', async () => {
    const res = await patchMerchant(
      {
        name: 'Merchant A Updated',
        defaultCurrency: 'usd',
        invoicePrefix: 'acm',
        vatRate: '7.5',
        invoiceDueDays: 14,
      },
      ownerToken,
      ids.merchantA,
    )
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toMatchObject({
      success: true,
      statusCode: 200,
      message: 'Merchant updated successfully',
      data: {
        id: ids.merchantA,
        name: 'Merchant A Updated',
        defaultCurrency: 'USD',
        invoicePrefix: 'ACM',
        vatRate: '7.50',
        invoiceDueDays: 14,
      },
    })

    const log = await prisma.activityLog.findFirst({
      where: { merchantId: ids.merchantA, action: 'merchant.update', entityId: ids.merchantA },
    })
    expect(log).not.toBeNull()
  })

  it('returns 400 on immutable fields or empty body', async () => {
    expect((await patchMerchant({}, ownerToken, ids.merchantA)).status).toBe(400)
    expect((await patchMerchant({ slug: 'hacked' }, ownerToken, ids.merchantA)).status).toBe(400)
  })

  it('returns 403 INSUFFICIENT_ROLE when an ADMIN tries to update', async () => {
    const res = await patchMerchant({ name: 'Nope' }, adminToken, ids.merchantA)
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ success: false, code: 'INSUFFICIENT_ROLE' })
  })

  it('returns 403 MERCHANT_ACCESS_DENIED when targeting another merchant', async () => {
    const res = await patchMerchant({ name: 'Nope' }, ownerToken, ids.merchantB)
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ success: false, code: 'MERCHANT_ACCESS_DENIED' })
  })

  it('returns 400 MERCHANT_ID_REQUIRED when X-Merchant-Id header is missing', async () => {
    const res = await patchMerchant({ name: 'Nope' }, ownerToken)
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ success: false, code: 'MERCHANT_ID_REQUIRED' })
  })

  it('returns 401 when unauthenticated', async () => {
    const res = await patchMerchant({ name: 'Nope' }, undefined, ids.merchantA)
    expect(res.status).toBe(401)
  })
})
