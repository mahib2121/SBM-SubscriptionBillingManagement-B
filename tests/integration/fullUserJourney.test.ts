import crypto from 'crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import app from '../../src/app'
import { prisma } from '../../src/app/lib/prisma'
import { startServer } from '../helpers/httpServer'

const run = crypto.randomBytes(4).toString('hex')
let server: Awaited<ReturnType<typeof startServer>>

const cleanup = {
  merchantId: '',
  userIds: [] as string[],
}

const jsonHeaders = (token?: string, merchantId?: string, extra: Record<string, string> = {}) => ({
  'content-type': 'application/json',
  ...(token ? { authorization: `Bearer ${token}` } : {}),
  ...(merchantId ? { 'x-merchant-id': merchantId } : {}),
  ...extra,
})

beforeAll(async () => {
  server = await startServer(app)
})

afterAll(async () => {
  await server?.close()
  if (cleanup.merchantId) {
    const where = { merchantId: cleanup.merchantId }
    await prisma.payment.deleteMany({ where })
    await prisma.invoiceLineItem.deleteMany({ where })
    await prisma.invoice.deleteMany({ where })
    await prisma.subscriptionEvent.deleteMany({ where })
    await prisma.subscription.deleteMany({ where })
    await prisma.customer.deleteMany({ where })
    await prisma.plan.deleteMany({ where })
    await prisma.product.deleteMany({ where })
    await prisma.activityLog.deleteMany({ where })
    await prisma.notification.deleteMany({ where })
    await prisma.invitation.deleteMany({ where })
    await prisma.membership.deleteMany({ where })
    await prisma.systemClock.deleteMany({ where })
    await prisma.merchant.deleteMany({ where: { id: cleanup.merchantId } })
  }
  if (cleanup.userIds.length > 0) {
    await prisma.refreshToken.deleteMany({ where: { userId: { in: cleanup.userIds } } })
    await prisma.user.deleteMany({ where: { id: { in: cleanup.userIds } } })
  }
  await prisma.$disconnect()
})

describe('Full end-to-end user journey (Owner -> Admin -> Billing -> Customer Pay & Manual Payment)', () => {
  it('completes the entire unseeded lifecycle across all three roles', async () => {
    const api = `${server.baseUrl}/api/v1`

    // 1. Owner registers (has zero merchants initially)
    const ownerEmail = `owner-e2e-${run}@test.local`
    const regOwner = await fetch(`${api}/auth/register`, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({ name: 'Rahim Owner', email: ownerEmail, password: 'password1234' }),
    })
    expect(regOwner.status).toBe(201)
    const ownerBody = await regOwner.json()
    const ownerToken: string = ownerBody.data.accessToken
    cleanup.userIds.push(ownerBody.data.user.id)

    const meBefore = await (await fetch(`${api}/auth/me`, { headers: jsonHeaders(ownerToken) })).json()
    expect(meBefore.data.memberships).toHaveLength(0)

    // 2. Owner creates Merchant via POST /merchants (onboarding)
    const createMerchant = await fetch(`${api}/merchants`, {
      method: 'POST',
      headers: jsonHeaders(ownerToken),
      body: JSON.stringify({
        name: `Ledgerly BD ${run}`,
        defaultCurrency: 'BDT',
        timezone: 'Asia/Dhaka',
        vatRate: '15.00',
      }),
    })
    expect(createMerchant.status).toBe(201)
    const merchant = (await createMerchant.json()).data
    cleanup.merchantId = merchant.id
    expect(merchant.vatRate).toBe('15.00')
    expect(merchant.isSandbox).toBe(true)

    // 3. Owner invites Admin; Admin registers & accepts invitation
    const adminEmail = `admin-e2e-${run}@test.local`
    const rawInviteToken = crypto.randomBytes(32).toString('hex')
    const tokenHash = crypto.createHash('sha256').update(rawInviteToken).digest('hex')

    // First test POST /members creates a Notification + Invitation
    const inviteRes = await fetch(`${api}/members`, {
      method: 'POST',
      headers: jsonHeaders(ownerToken, merchant.id),
      body: JSON.stringify({ email: `other-invite-${run}@test.local`, role: 'ADMIN' }),
    })
    expect(inviteRes.status).toBe(201)

    // Create deterministic token invitation for adminEmail to test preview + accept HTTP flow
    await prisma.invitation.create({
      data: {
        merchantId: merchant.id,
        email: adminEmail,
        role: 'ADMIN',
        tokenHash,
        status: 'PENDING',
        invitedById: ownerBody.data.user.id,
        expiresAt: new Date(Date.now() + 7 * 86_400_000),
      },
    })

    // Public GET /invitations/:token
    const previewRes = await fetch(`${api}/invitations/${rawInviteToken}`)
    expect(previewRes.status).toBe(200)
    const preview = (await previewRes.json()).data
    expect(preview).toMatchObject({
      email: adminEmail,
      role: 'ADMIN',
      status: 'PENDING',
      merchant: { id: merchant.id, name: merchant.name },
    })

    // Wrong logged-in user (Owner) attempting to accept Admin's invite -> 403 INVITATION_EMAIL_MISMATCH
    const wrongAccept = await fetch(`${api}/invitations/accept`, {
      method: 'POST',
      headers: jsonHeaders(ownerToken),
      body: JSON.stringify({ token: rawInviteToken }),
    })
    expect(wrongAccept.status).toBe(403)
    expect((await wrongAccept.json()).code).toBe('INVITATION_EMAIL_MISMATCH')

    // Admin registers and accepts invitation
    const regAdmin = await fetch(`${api}/auth/register`, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({ name: 'Karim Admin', email: adminEmail, password: 'password1234' }),
    })
    expect(regAdmin.status).toBe(201)
    const adminBody = await regAdmin.json()
    const adminToken: string = adminBody.data.accessToken
    cleanup.userIds.push(adminBody.data.user.id)

    const acceptRes = await fetch(`${api}/invitations/accept`, {
      method: 'POST',
      headers: jsonHeaders(adminToken),
      body: JSON.stringify({ token: rawInviteToken }),
    })
    expect(acceptRes.status).toBe(200)
    expect((await acceptRes.json()).data.membership).toMatchObject({
      merchantId: merchant.id,
      role: 'ADMIN',
    })

    // 4. Owner/Admin sets up Product & two Plans (Starter with 14d trial + setupFee, Growth for upgrade)
    const prodRes = await fetch(`${api}/products`, {
      method: 'POST',
      headers: jsonHeaders(adminToken, merchant.id),
      body: JSON.stringify({ name: 'Cloud ERP', description: 'Bangladesh SME ERP' }),
    })
    expect(prodRes.status).toBe(201)
    const product = (await prodRes.json()).data

    const planStarterRes = await fetch(`${api}/plans`, {
      method: 'POST',
      headers: jsonHeaders(adminToken, merchant.id),
      body: JSON.stringify({
        productId: product.id,
        name: 'Starter Monthly',
        amount: 2000,
        currency: 'BDT',
        interval: 'MONTH',
        intervalCount: 1,
        trialDays: 14,
        setupFee: 500,
      }),
    })
    expect(planStarterRes.status).toBe(201)
    const starterPlan = (await planStarterRes.json()).data

    const planGrowthRes = await fetch(`${api}/plans`, {
      method: 'POST',
      headers: jsonHeaders(adminToken, merchant.id),
      body: JSON.stringify({
        productId: product.id,
        name: 'Growth Monthly',
        amount: 4000,
        currency: 'BDT',
        interval: 'MONTH',
        intervalCount: 1,
        trialDays: 0,
        setupFee: 0,
      }),
    })
    expect(planGrowthRes.status).toBe(201)
    const growthPlan = (await planGrowthRes.json()).data

    // 5. Admin creates Customer & subscribes to Starter Monthly (starts in TRIALING, 0 invoices)
    const custRes = await fetch(`${api}/customers`, {
      method: 'POST',
      headers: jsonHeaders(adminToken, merchant.id),
      body: JSON.stringify({
        name: 'Bengal Textiles Ltd',
        email: `billing-${run}@bengaltextiles.bd`,
        company: 'Bengal Textiles Ltd',
      }),
    })
    expect(custRes.status).toBe(201)
    const customer = (await custRes.json()).data

    const subRes = await fetch(`${api}/subscriptions`, {
      method: 'POST',
      headers: jsonHeaders(adminToken, merchant.id),
      body: JSON.stringify({ customerId: customer.id, planId: starterPlan.id }),
    })
    expect(subRes.status).toBe(201)
    const sub = (await subRes.json()).data
    expect(sub.status).toBe('TRIALING')

    // 6. Advance Simulation Clock +15 days -> Trial ends, Subscription ACTIVE, Invoice #1 created with setup fee + 15% VAT
    const sim15 = await fetch(`${api}/simulation/clock`, {
      method: 'POST',
      headers: jsonHeaders(adminToken, merchant.id),
      body: JSON.stringify({ advanceDays: 15 }),
    })
    expect(sim15.status).toBe(200)
    const sim15Data = (await sim15.json()).data
    expect(sim15Data.clock.isSimulated).toBe(true)
    expect(sim15Data.run).toMatchObject({
      trialsEnded: 1,
      invoicesCreated: 1,
      overdue: 0,
      pastDue: 0,
    })

    // Verify Invoice #1: subtotal 2000 + 500 setup = 2500, VAT 15% = 375, total = 2875.00
    const invList1 = await (await fetch(`${api}/invoices`, { headers: jsonHeaders(adminToken, merchant.id) })).json()
    expect(invList1.data).toHaveLength(1)
    const inv1 = invList1.data[0]
    expect(inv1).toMatchObject({
      status: 'OPEN',
      subtotal: '2500.00',
      vatAmount: '375.00',
      total: '2875.00',
      amountDue: '2875.00',
    })

    // 7. Customer opens Public Pay Page & downloads Public PDF without logging in
    const pubPayRes = await fetch(`${api}/pay/${inv1.payToken}`)
    expect(pubPayRes.status).toBe(200)
    const pubPay = (await pubPayRes.json()).data
    expect(pubPay.number).toBe(inv1.number)
    expect(pubPay.total).toBe('2875.00')

    const pubPdfRes = await fetch(`${api}/pay/${inv1.payToken}/pdf`)
    expect(pubPdfRes.status).toBe(200)
    expect(pubPdfRes.headers.get('content-type')).toBe('application/pdf')
    const pdfBytes = Buffer.from(await pubPdfRes.arrayBuffer())
    expect(pdfBytes.subarray(0, 5).toString('ascii')).toBe('%PDF-')

    // 8. Advance Simulation Clock +10 days (past 7-day dueDate) -> Invoice OVERDUE, Subscription PAST_DUE
    const simOverdue = await fetch(`${api}/simulation/clock`, {
      method: 'POST',
      headers: jsonHeaders(adminToken, merchant.id),
      body: JSON.stringify({ advanceDays: 10 }),
    })
    expect(simOverdue.status).toBe(200)
    const simOverdueData = (await simOverdue.json()).data
    expect(simOverdueData.run).toMatchObject({
      overdue: 1,
      pastDue: 1,
    })

    // 9. Admin records partial bKash payment (1000.00), verifies idempotency replay, then pays remaining 1875.00 -> PAID & ACTIVE!
    const partialRes = await fetch(`${api}/invoices/${inv1.id}/payments`, {
      method: 'POST',
      headers: jsonHeaders(adminToken, merchant.id, { 'idempotency-key': `idem-partial-${run}` }),
      body: JSON.stringify({
        amount: '1000.00',
        method: 'BKASH',
        reference: 'BKASH-TXN-1',
        paidAt: '2026-12-27',
      }),
    })
    expect(partialRes.status).toBe(201)
    const partialBody = (await partialRes.json()).data
    expect(partialBody.invoice.amountPaid).toBe('1000.00')
    expect(partialBody.invoice.status).toBe('OVERDUE') // partially paid overdue invoice stays OVERDUE
    expect(partialBody.subscription.status).toBe('PAST_DUE')

    // Replay same Idempotency-Key -> 200 OK without double-crediting
    const replayRes = await fetch(`${api}/invoices/${inv1.id}/payments`, {
      method: 'POST',
      headers: jsonHeaders(adminToken, merchant.id, { 'idempotency-key': `idem-partial-${run}` }),
      body: JSON.stringify({
        amount: '1000.00',
        method: 'BKASH',
        reference: 'BKASH-TXN-1',
        paidAt: '2026-12-27',
      }),
    })
    expect(replayRes.status).toBe(200)
    expect((await replayRes.json()).data.invoice.amountPaid).toBe('1000.00')

    // Pay remaining 1875.00 by CASH -> Invoice PAID & Subscription restored PAST_DUE -> ACTIVE!
    const finalPayRes = await fetch(`${api}/invoices/${inv1.id}/payments`, {
      method: 'POST',
      headers: jsonHeaders(adminToken, merchant.id, { 'idempotency-key': `idem-final-${run}` }),
      body: JSON.stringify({
        amount: '1875.00',
        method: 'CASH',
        reference: 'CASH-RCPT-2',
        paidAt: '2026-12-27',
      }),
    })
    expect(finalPayRes.status).toBe(201)
    const finalPayBody = (await finalPayRes.json()).data
    expect(finalPayBody.invoice.status).toBe('PAID')
    expect(finalPayBody.subscription.status).toBe('ACTIVE')

    // 10. Schedule plan upgrade to Growth Monthly (4000 BDT, no setup fee) & advance +25 days -> Renewal Invoice #2 uses Growth Monthly!
    const changePlanRes = await fetch(`${api}/subscriptions/${sub.id}/change-plan`, {
      method: 'POST',
      headers: jsonHeaders(adminToken, merchant.id),
      body: JSON.stringify({ planId: growthPlan.id }),
    })
    expect(changePlanRes.status).toBe(200)
    expect((await changePlanRes.json()).data.pendingPlanId).toBe(growthPlan.id)

    const simRenew = await fetch(`${api}/simulation/clock`, {
      method: 'POST',
      headers: jsonHeaders(adminToken, merchant.id),
      body: JSON.stringify({ advanceDays: 25 }),
    })
    expect(simRenew.status).toBe(200)
    const simRenewData = (await simRenew.json()).data
    expect(simRenewData.run).toMatchObject({
      renewed: 1,
      invoicesCreated: 1,
    })

    const invList2 = await (await fetch(`${api}/invoices`, { headers: jsonHeaders(adminToken, merchant.id) })).json()
    expect(invList2.data).toHaveLength(2)
    // Renewal invoice: Growth Monthly 4000.00 + 15% VAT (600.00) = 4600.00 (no setup fee on renewal!)
    const inv2 = invList2.data.find((i: { id: string }) => i.id !== inv1.id)
    expect(inv2).toMatchObject({
      subtotal: '4000.00',
      vatAmount: '600.00',
      total: '4600.00',
    })

    // 11. Verify Activity Log, Analytics MRR, and Notification rows
    const activityRes = await fetch(`${api}/activity?limit=50`, {
      headers: jsonHeaders(ownerToken, merchant.id),
    })
    expect(activityRes.status).toBe(200)
    const activities = (await activityRes.json()).data as { action: string }[]
    const actions = activities.map(a => a.action)
    expect(actions).toEqual(
      expect.arrayContaining([
        'merchant.create',
        'member.accept_invitation',
        'subscription.create',
        'subscription.trial_ended',
        'payment.record_manual',
        'subscription.change_plan_scheduled',
        'subscription.renew',
      ]),
    )

    const notifications = await prisma.notification.findMany({ where: { merchantId: merchant.id } })
    expect(notifications.map(n => n.type)).toEqual(
      expect.arrayContaining(['TEAM_INVITATION', 'INVOICE_ISSUED', 'PAYMENT_RECEIPT']),
    )

    const summaryRes = await fetch(`${api}/analytics/summary`, {
      headers: jsonHeaders(ownerToken, merchant.id),
    })
    expect(summaryRes.status).toBe(200)
  })
})
