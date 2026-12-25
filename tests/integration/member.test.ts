import crypto from 'crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import app from '../../src/app'
import config from '../../src/app/config'
import { prisma } from '../../src/app/lib/prisma'
import { jwtUtils } from '../../src/app/utils/jwt'
import { startServer } from '../helpers/httpServer'

const run = crypto.randomBytes(4).toString('hex')

let server: Awaited<ReturnType<typeof startServer>>
const ids = {
  owner: '',
  admin: '',
  otherUser: '',
  merchantA: '',
  merchantB: '',
  ownerMemA: '',
  adminMemA: '',
  otherMemB: '',
}
let ownerToken = ''
let adminToken = ''
const invitedEmail = `invited-${run}@test.local`

const tokenFor = (user: { id: string; email: string; name: string }) =>
  jwtUtils.createToken(
    { userId: user.id, email: user.email, name: user.name, platformRole: 'USER' },
    config.jwt_access_secret,
    '5m',
  )

const getMembers = (token: string, merchantId?: string, query = '') =>
  fetch(`${server.baseUrl}/api/v1/members${query}`, {
    headers: {
      authorization: `Bearer ${token}`,
      ...(merchantId ? { 'x-merchant-id': merchantId } : {}),
    },
  })

const inviteMember = (body: unknown, token?: string, merchantId?: string) =>
  fetch(`${server.baseUrl}/api/v1/members`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(merchantId ? { 'x-merchant-id': merchantId } : {}),
    },
    body: JSON.stringify(body),
  })

const patchMember = (id: string, body: unknown, token?: string, merchantId?: string) =>
  fetch(`${server.baseUrl}/api/v1/members/${id}`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(merchantId ? { 'x-merchant-id': merchantId } : {}),
    },
    body: JSON.stringify(body),
  })

const deleteMember = (id: string, token?: string, merchantId?: string) =>
  fetch(`${server.baseUrl}/api/v1/members/${id}`, {
    method: 'DELETE',
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(merchantId ? { 'x-merchant-id': merchantId } : {}),
    },
  })

beforeAll(async () => {
  const owner = await prisma.user.create({
    data: { email: `mem-owner-${run}@test.local`, name: 'Owner Person', passwordHash: 'secret-hash' },
  })
  const admin = await prisma.user.create({
    data: { email: `mem-admin-${run}@test.local`, name: 'Alice Admin', passwordHash: 'secret-hash' },
  })
  const otherUser = await prisma.user.create({
    data: { email: `mem-other-${run}@test.local`, name: 'Other Person', passwordHash: 'secret-hash' },
  })
  const merchantA = await prisma.merchant.create({
    data: { name: 'Merchant A', slug: `mem-list-a-${run}` },
  })
  const merchantB = await prisma.merchant.create({
    data: { name: 'Merchant B', slug: `mem-list-b-${run}` },
  })

  const ownerMemA = await prisma.membership.create({
    data: { userId: owner.id, merchantId: merchantA.id, role: 'OWNER' },
  })
  const adminMemA = await prisma.membership.create({
    data: { userId: admin.id, merchantId: merchantA.id, role: 'ADMIN' },
  })
  const otherMemB = await prisma.membership.create({
    data: { userId: otherUser.id, merchantId: merchantB.id, role: 'OWNER' },
  })

  Object.assign(ids, {
    owner: owner.id,
    admin: admin.id,
    otherUser: otherUser.id,
    merchantA: merchantA.id,
    merchantB: merchantB.id,
    ownerMemA: ownerMemA.id,
    adminMemA: adminMemA.id,
    otherMemB: otherMemB.id,
  })
  ownerToken = tokenFor(owner)
  adminToken = tokenFor(admin)
  server = await startServer(app)
})

afterAll(async () => {
  await server?.close()
  const merchantIds = [ids.merchantA, ids.merchantB].filter(Boolean)
  const userIds = [ids.owner, ids.admin, ids.otherUser].filter(Boolean)
  await prisma.activityLog.deleteMany({ where: { merchantId: { in: merchantIds } } })
  await prisma.invitation.deleteMany({ where: { merchantId: { in: merchantIds } } })
  await prisma.membership.deleteMany({ where: { merchantId: { in: merchantIds } } })
  await prisma.merchant.deleteMany({ where: { id: { in: merchantIds } } })
  await prisma.user.deleteMany({ where: { id: { in: userIds } } })
  await prisma.$disconnect()
})

describe('GET /api/v1/members', () => {
  it('lists only members of the requested merchant with nested user and without passwordHash', async () => {
    const res = await getMembers(ownerToken, ids.merchantA)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.meta).toEqual({ page: 1, limit: 20, total: 2, totalPages: 1 })
    expect(body.data.map((m: { userId: string }) => m.userId).sort()).toEqual([ids.admin, ids.owner].sort())
    expect(body.data[0].user).not.toHaveProperty('passwordHash')
  })

  it('allows an ADMIN member to list members', async () => {
    const res = await getMembers(adminToken, ids.merchantA)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.meta.total).toBe(2)
  })

  it('filters by role and search', async () => {
    const res = await getMembers(ownerToken, ids.merchantA, '?role=ADMIN&search=alice')
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.meta.total).toBe(1)
    expect(body.data[0].userId).toBe(ids.admin)
  })

  it('returns 400 on invalid query parameters', async () => {
    const res = await getMembers(ownerToken, ids.merchantA, '?role=INVALID')
    expect(res.status).toBe(400)
  })

  it('returns 403 for another merchant', async () => {
    const res = await getMembers(ownerToken, ids.merchantB)
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ success: false, code: 'MERCHANT_ACCESS_DENIED' })
  })

  it('returns 400 when X-Merchant-Id header is missing', async () => {
    const res = await getMembers(ownerToken)
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ success: false, code: 'MERCHANT_ID_REQUIRED' })
  })

  it('returns 401 when unauthenticated', async () => {
    const res = await fetch(`${server.baseUrl}/api/v1/members`, {
      headers: { 'x-merchant-id': ids.merchantA },
    })
    expect(res.status).toBe(401)
  })
})

describe('POST /api/v1/members', () => {
  it('allows an OWNER to invite a new email, stores tokenHash, writes ActivityLog, and omits tokenHash in response', async () => {
    const res = await inviteMember(
      { email: invitedEmail.toUpperCase(), role: 'ADMIN' },
      ownerToken,
      ids.merchantA,
    )
    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body).toMatchObject({
      success: true,
      statusCode: 201,
      message: 'Invitation sent successfully',
      data: {
        merchantId: ids.merchantA,
        email: invitedEmail,
        role: 'ADMIN',
        status: 'PENDING',
        invitedById: ids.owner,
      },
    })
    expect(body.data).not.toHaveProperty('tokenHash')

    const saved = await prisma.invitation.findUnique({ where: { id: body.data.id } })
    expect(saved?.tokenHash).toMatch(/^[a-f0-9]{64}$/)

    const log = await prisma.activityLog.findFirst({
      where: { merchantId: ids.merchantA, action: 'member.invite', entityId: body.data.id },
    })
    expect(log).not.toBeNull()
  })

  it('returns 409 INVITATION_ALREADY_EXISTS for a duplicate pending invite', async () => {
    const res = await inviteMember({ email: invitedEmail, role: 'ADMIN' }, ownerToken, ids.merchantA)
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ success: false, code: 'INVITATION_ALREADY_EXISTS' })
  })

  it('returns 409 MEMBER_ALREADY_EXISTS when inviting an existing member', async () => {
    const res = await inviteMember(
      { email: `mem-admin-${run}@test.local`, role: 'ADMIN' },
      ownerToken,
      ids.merchantA,
    )
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ success: false, code: 'MEMBER_ALREADY_EXISTS' })
  })

  it('returns 403 INSUFFICIENT_ROLE when an ADMIN tries to invite', async () => {
    const res = await inviteMember(
      { email: `blocked-${run}@test.local`, role: 'ADMIN' },
      adminToken,
      ids.merchantA,
    )
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ success: false, code: 'INSUFFICIENT_ROLE' })
  })

  it('returns 403 MERCHANT_ACCESS_DENIED when targeting another merchant', async () => {
    const res = await inviteMember(
      { email: `cross-${run}@test.local`, role: 'ADMIN' },
      ownerToken,
      ids.merchantB,
    )
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ success: false, code: 'MERCHANT_ACCESS_DENIED' })
  })

  it('returns 400 MERCHANT_ID_REQUIRED when X-Merchant-Id header is missing', async () => {
    const res = await inviteMember({ email: `noheader-${run}@test.local`, role: 'ADMIN' }, ownerToken)
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ success: false, code: 'MERCHANT_ID_REQUIRED' })
  })

  it('returns 401 when unauthenticated', async () => {
    const res = await inviteMember(
      { email: `unauth-${run}@test.local`, role: 'ADMIN' },
      undefined,
      ids.merchantA,
    )
    expect(res.status).toBe(401)
  })

  it('returns 400 on invalid body', async () => {
    const res = await inviteMember({ email: 'bad-email', role: 'ADMIN' }, ownerToken, ids.merchantA)
    expect(res.status).toBe(400)
  })
})

describe('PATCH /api/v1/members/:id', () => {
  it('returns 422 LAST_OWNER_REQUIRED when demoting the last owner', async () => {
    const res = await patchMember(ids.ownerMemA, { role: 'ADMIN' }, ownerToken, ids.merchantA)
    expect(res.status).toBe(422)
    expect(await res.json()).toMatchObject({ success: false, code: 'LAST_OWNER_REQUIRED' })
  })

  it('promotes ADMIN to OWNER, allows self-demotion when 2 owners exist, and logs activity', async () => {
    const promote = await patchMember(ids.adminMemA, { role: 'OWNER' }, ownerToken, ids.merchantA)
    expect(promote.status).toBe(200)
    const promotedBody = await promote.json()
    expect(promotedBody.data.role).toBe('OWNER')

    const demoteSelf = await patchMember(ids.ownerMemA, { role: 'ADMIN' }, ownerToken, ids.merchantA)
    expect(demoteSelf.status).toBe(200)
    expect((await demoteSelf.json()).data.role).toBe('ADMIN')

    // Restore original roles using the newly promoted owner.
    const restoreOwner = await patchMember(ids.ownerMemA, { role: 'OWNER' }, adminToken, ids.merchantA)
    expect(restoreOwner.status).toBe(200)
    const restoreAdmin = await patchMember(ids.adminMemA, { role: 'ADMIN' }, ownerToken, ids.merchantA)
    expect(restoreAdmin.status).toBe(200)

    const log = await prisma.activityLog.findFirst({
      where: { merchantId: ids.merchantA, action: 'member.updateRole', entityId: ids.adminMemA },
    })
    expect(log).not.toBeNull()
  })

  it('returns 404 MEMBER_NOT_FOUND for another merchant membership id', async () => {
    const res = await patchMember(ids.otherMemB, { role: 'ADMIN' }, ownerToken, ids.merchantA)
    expect(res.status).toBe(404)
    expect(await res.json()).toMatchObject({ success: false, code: 'MEMBER_NOT_FOUND' })
  })

  it('returns 403 INSUFFICIENT_ROLE for an ADMIN', async () => {
    const res = await patchMember(ids.ownerMemA, { role: 'ADMIN' }, adminToken, ids.merchantA)
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ success: false, code: 'INSUFFICIENT_ROLE' })
  })

  it('returns 401 when unauthenticated', async () => {
    const res = await patchMember(ids.adminMemA, { role: 'OWNER' }, undefined, ids.merchantA)
    expect(res.status).toBe(401)
  })
})

describe('DELETE /api/v1/members/:id', () => {
  it('returns 422 LAST_OWNER_REQUIRED when removing the last owner', async () => {
    const res = await deleteMember(ids.ownerMemA, ownerToken, ids.merchantA)
    expect(res.status).toBe(422)
    expect(await res.json()).toMatchObject({ success: false, code: 'LAST_OWNER_REQUIRED' })
  })

  it('returns 404 MEMBER_NOT_FOUND for another merchant membership id', async () => {
    const res = await deleteMember(ids.otherMemB, ownerToken, ids.merchantA)
    expect(res.status).toBe(404)
    expect(await res.json()).toMatchObject({ success: false, code: 'MEMBER_NOT_FOUND' })
  })

  it('returns 403 INSUFFICIENT_ROLE for an ADMIN', async () => {
    const res = await deleteMember(ids.ownerMemA, adminToken, ids.merchantA)
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ success: false, code: 'INSUFFICIENT_ROLE' })
  })

  it('returns 401 when unauthenticated', async () => {
    const res = await deleteMember(ids.adminMemA, undefined, ids.merchantA)
    expect(res.status).toBe(401)
  })

  it('removes an ADMIN member and writes ActivityLog', async () => {
    const res = await deleteMember(ids.adminMemA, ownerToken, ids.merchantA)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toMatchObject({
      success: true,
      statusCode: 200,
      message: 'Member removed successfully',
      data: { id: ids.adminMemA, role: 'ADMIN' },
    })

    const deleted = await prisma.membership.findUnique({ where: { id: ids.adminMemA } })
    expect(deleted).toBeNull()

    const log = await prisma.activityLog.findFirst({
      where: { merchantId: ids.merchantA, action: 'member.remove', entityId: ids.adminMemA },
    })
    expect(log).not.toBeNull()
  })
})
