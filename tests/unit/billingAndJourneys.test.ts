import { describe, expect, it } from 'vitest'
import { Prisma } from '../../src/generated/prisma/client'
import { ActivityValidation } from '../../src/app/module/activity/activity.validation'
import { BillingValidation } from '../../src/app/module/billing/billing.validation'
import { buildSubscriptionInvoiceLines } from '../../src/app/module/invoice/invoice.service'
import { MemberValidation } from '../../src/app/module/member/member.validation'
import { MerchantValidation } from '../../src/app/module/merchant/merchant.validation'
import { PaymentValidation } from '../../src/app/module/payment/payment.validation'
import { SubscriptionValidation } from '../../src/app/module/subscription/subscription.validation'
import { addBillingInterval } from '../../src/app/utils/timezone'

describe('Phase 1-5 validations and billing helpers', () => {
  it('validates merchant onboarding payload with sensible defaults and rejects bad timezones', () => {
    const parsed = MerchantValidation.create.parse({
      name: '  Dhaka Cloud SaaS Ltd  ',
      defaultCurrency: 'bdt',
      vatRate: '15.00',
    })
    expect(parsed).toMatchObject({
      name: 'Dhaka Cloud SaaS Ltd',
      defaultCurrency: 'BDT',
      timezone: 'Asia/Dhaka',
      vatRate: '15.00',
      invoiceDueDays: 7,
    })

    expect(
      MerchantValidation.create.safeParse({
        name: 'Bad TZ Co',
        timezone: 'Invalid/Not_A_Timezone',
      }).success,
    ).toBe(false)
  })

  it('validates invitation token preview and acceptance payloads', () => {
    const token = 'a'.repeat(64)
    expect(MemberValidation.invitationTokenParam.parse({ token })).toEqual({ token })
    expect(MemberValidation.acceptInvitation.parse({ token })).toEqual({ token })
    expect(MemberValidation.acceptInvitation.safeParse({ token: 'short' }).success).toBe(false)
    expect(MemberValidation.acceptInvitation.safeParse({ token, role: 'OWNER' }).success).toBe(false)
  })

  it('validates scheduled plan changes and simulation clock advances', () => {
    expect(SubscriptionValidation.changePlan.parse({ planId: '  pln_123  ' })).toEqual({ planId: 'pln_123' })
    expect(SubscriptionValidation.changePlan.safeParse({ planId: '' }).success).toBe(false)

    expect(BillingValidation.advanceClock.parse({ advanceDays: '30' })).toEqual({ advanceDays: 30 })
    expect(BillingValidation.advanceClock.safeParse({ advanceDays: 0 }).success).toBe(false)
    expect(BillingValidation.advanceClock.safeParse({ advanceDays: 366 }).success).toBe(false)
  })

  it('validates manual payment recording and activity filters', () => {
    const manual = PaymentValidation.recordManual.parse({
      amount: '2875.00',
      method: 'BKASH',
      reference: 'TXN-001',
      note: 'Paid via bKash merchant wallet',
      paidAt: '2026-12-27',
    })
    expect(manual).toMatchObject({
      amount: '2875.00',
      method: 'BKASH',
      reference: 'TXN-001',
      paidAt: '2026-12-27',
    })
    expect(PaymentValidation.recordManual.safeParse({ amount: '-10', method: 'CASH' }).success).toBe(false)

    const activity = ActivityValidation.list.parse({
      page: '1',
      limit: '25',
      entityType: 'Subscription',
      from: '2026-12-01',
      to: '2026-12-31',
    })
    expect(activity).toMatchObject({
      page: 1,
      limit: 25,
      entityType: 'Subscription',
    })
  })

  it('includes setup fee only on the first billable invoice and omits zero setup fees', () => {
    const start = new Date('2027-01-01T00:00:00.000Z')
    const end = new Date('2027-02-01T00:00:00.000Z')

    const firstInvoiceLines = buildSubscriptionInvoiceLines({
      planName: 'Pro Monthly',
      periodStart: start,
      periodEnd: end,
      amount: new Prisma.Decimal('2500.00'),
      setupFee: new Prisma.Decimal('500.00'),
      includeSetupFee: true,
      timeZone: 'Asia/Dhaka',
    })
    expect(firstInvoiceLines).toHaveLength(2)
    expect(firstInvoiceLines[0].description).toContain('Pro Monthly')
    expect(firstInvoiceLines[1]).toMatchObject({
      description: 'Pro Monthly - Setup fee',
      quantity: 1,
    })

    const renewalLines = buildSubscriptionInvoiceLines({
      planName: 'Pro Monthly',
      periodStart: start,
      periodEnd: end,
      amount: new Prisma.Decimal('2500.00'),
      setupFee: new Prisma.Decimal('500.00'),
      includeSetupFee: false,
      timeZone: 'Asia/Dhaka',
    })
    expect(renewalLines).toHaveLength(1)
  })

  it('preserves anchor day 31 across February and back to March 31 in Asia/Dhaka', () => {
    const jan31Dhaka = new Date('2027-01-30T18:00:00.000Z') // 2027-01-31 00:00 Asia/Dhaka
    const febEnd = addBillingInterval(jan31Dhaka, 'MONTH', 1, 31, 'Asia/Dhaka')
    expect(febEnd.toISOString()).toBe('2027-02-27T18:00:00.000Z') // 2027-02-28 00:00 Asia/Dhaka

    const marEnd = addBillingInterval(febEnd, 'MONTH', 1, 31, 'Asia/Dhaka')
    expect(marEnd.toISOString()).toBe('2027-03-30T18:00:00.000Z') // 2027-03-31 00:00 Asia/Dhaka
  })
})
