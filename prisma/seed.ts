import 'dotenv/config'
import bcrypt from 'bcryptjs'
import { Prisma } from '../src/generated/prisma/client'
import { prisma } from '../src/app/lib/prisma'

const DEFAULT_PASSWORD = 'Test@1234'

const daysAgo = (days: number): Date => new Date(Date.now() - days * 86_400_000)
const daysFromNow = (days: number): Date => new Date(Date.now() + days * 86_400_000)

async function main() {
  console.log('Seeding Ledgerly database with Bangladeshi business data...')

  const passwordHash = await bcrypt.hash(DEFAULT_PASSWORD, 10)

  // ── 1. Merchants ──────────────────────────────────────────
  const phMerchant = await prisma.merchant.upsert({
    where: { slug: 'programming-hero-bd' },
    update: {},
    create: {
      id: 'seed_ph_merchant',
      name: 'Programming Hero Technologies Ltd',
      slug: 'programming-hero-bd',
      email: 'billing@programminghero.com',
      phone: '+880 1711-002233',
      address: 'Level 4, Road 11, Banani, Dhaka 1213',
      vatNumber: 'BIN-001928374-0102',
      defaultCurrency: 'BDT',
      timezone: 'Asia/Dhaka',
      vatRate: new Prisma.Decimal('15.00'),
      invoicePrefix: 'PH',
      nextInvoiceSeq: 12,
      invoiceDueDays: 7,
      isSandbox: true,
      isActive: true,
    },
  })

  const ledgerlyMerchant = await prisma.merchant.upsert({
    where: { slug: 'ledgerly-cloud-bd' },
    update: {},
    create: {
      id: 'seed_ledgerly_merchant',
      name: 'Ledgerly Cloud Solutions BD',
      slug: 'ledgerly-cloud-bd',
      email: 'accounts@ledgerly.com',
      phone: '+880 1811-445566',
      address: 'House 24, Road 7, Dhanmondi, Dhaka 1205',
      vatNumber: 'BIN-004829104-0201',
      defaultCurrency: 'BDT',
      timezone: 'Asia/Dhaka',
      vatRate: new Prisma.Decimal('15.00'),
      invoicePrefix: 'LDG',
      nextInvoiceSeq: 4,
      invoiceDueDays: 7,
      isSandbox: true,
      isActive: true,
    },
  })

  // ── 2. Users (Password for all: Test@1234) ────────────────
  const ownerPh = await prisma.user.upsert({
    where: { email: 'owner1@programminghero.com' },
    update: { passwordHash, isActive: true, deletedAt: null },
    create: {
      email: 'owner1@programminghero.com',
      name: 'Jhankar Mahbub',
      phone: '+880 1711-223344',
      passwordHash,
      platformRole: 'USER',
      isActive: true,
    },
  })

  const ownerLedgerly = await prisma.user.upsert({
    where: { email: 'owner1@ledgerly.com' },
    update: { passwordHash, isActive: true, deletedAt: null },
    create: {
      email: 'owner1@ledgerly.com',
      name: 'Tanvir Ahmed',
      phone: '+880 1811-334455',
      passwordHash,
      platformRole: 'USER',
      isActive: true,
    },
  })

  const adminLedgerly = await prisma.user.upsert({
    where: { email: 'admin1@ledgerly.com' },
    update: { passwordHash, isActive: true, deletedAt: null },
    create: {
      email: 'admin1@ledgerly.com',
      name: 'Farhana Rahman',
      phone: '+880 1911-556677',
      passwordHash,
      platformRole: 'USER',
      isActive: true,
    },
  })

  const platformAdmin = await prisma.user.upsert({
    where: { email: 'platform_admin1@ledgerly.com' },
    update: { passwordHash, platformRole: 'PLATFORM_ADMIN', isActive: true, deletedAt: null },
    create: {
      email: 'platform_admin1@ledgerly.com',
      name: 'Arif Chowdhury',
      phone: '+880 1611-778899',
      passwordHash,
      platformRole: 'PLATFORM_ADMIN',
      isActive: true,
    },
  })

  // ── 3. Memberships ────────────────────────────────────────
  const memberships = [
    { userId: ownerPh.id, merchantId: phMerchant.id, role: 'OWNER' as const },
    // Multi-merchant switcher demo: owner1@programminghero.com is OWNER of PH and ADMIN of Ledgerly Cloud
    { userId: ownerPh.id, merchantId: ledgerlyMerchant.id, role: 'ADMIN' as const },
    { userId: ownerLedgerly.id, merchantId: ledgerlyMerchant.id, role: 'OWNER' as const },
    { userId: adminLedgerly.id, merchantId: phMerchant.id, role: 'ADMIN' as const },
    { userId: platformAdmin.id, merchantId: phMerchant.id, role: 'ADMIN' as const },
  ]

  for (const m of memberships) {
    await prisma.membership.upsert({
      where: { userId_merchantId: { userId: m.userId, merchantId: m.merchantId } },
      update: { role: m.role },
      create: m,
    })
  }

  // ── 4. Products & Plans (Programming Hero) ────────────────
  const prodLms = await prisma.product.upsert({
    where: { id: 'seed_ph_prod_lms' },
    update: {},
    create: {
      id: 'seed_ph_prod_lms',
      merchantId: phMerchant.id,
      name: 'PH Cloud LMS',
      description: 'Cloud learning management platform for Bangladeshi universities and tech institutes.',
      isActive: true,
    },
  })

  const prodHr = await prisma.product.upsert({
    where: { id: 'seed_ph_prod_hr' },
    update: {},
    create: {
      id: 'seed_ph_prod_hr',
      merchantId: phMerchant.id,
      name: 'PH Payroll & HR',
      description: 'Automated salary, attendance, and tax management for software teams in Bangladesh.',
      isActive: true,
    },
  })

  const planStarter = await prisma.plan.upsert({
    where: { id: 'seed_ph_plan_starter' },
    update: {},
    create: {
      id: 'seed_ph_plan_starter',
      merchantId: phMerchant.id,
      productId: prodLms.id,
      name: 'Starter Monthly',
      amount: new Prisma.Decimal('2500.00'),
      currency: 'BDT',
      interval: 'MONTH',
      intervalCount: 1,
      trialDays: 14,
      setupFee: new Prisma.Decimal('500.00'),
      isActive: true,
    },
  })

  const planGrowth = await prisma.plan.upsert({
    where: { id: 'seed_ph_plan_growth' },
    update: {},
    create: {
      id: 'seed_ph_plan_growth',
      merchantId: phMerchant.id,
      productId: prodLms.id,
      name: 'Growth Monthly',
      amount: new Prisma.Decimal('6000.00'),
      currency: 'BDT',
      interval: 'MONTH',
      intervalCount: 1,
      trialDays: 7,
      setupFee: new Prisma.Decimal('1000.00'),
      isActive: true,
    },
  })

  const planEnterprise = await prisma.plan.upsert({
    where: { id: 'seed_ph_plan_enterprise' },
    update: {},
    create: {
      id: 'seed_ph_plan_enterprise',
      merchantId: phMerchant.id,
      productId: prodLms.id,
      name: 'Enterprise Annual',
      amount: new Prisma.Decimal('60000.00'),
      currency: 'BDT',
      interval: 'YEAR',
      intervalCount: 1,
      trialDays: 0,
      setupFee: new Prisma.Decimal('2500.00'),
      isActive: true,
    },
  })

  const planHrTeam = await prisma.plan.upsert({
    where: { id: 'seed_ph_plan_hr_team' },
    update: {},
    create: {
      id: 'seed_ph_plan_hr_team',
      merchantId: phMerchant.id,
      productId: prodHr.id,
      name: 'HR Team Monthly',
      amount: new Prisma.Decimal('3500.00'),
      currency: 'BDT',
      interval: 'MONTH',
      intervalCount: 1,
      trialDays: 14,
      setupFee: new Prisma.Decimal('0.00'),
      isActive: true,
    },
  })

  const planHrQuarter = await prisma.plan.upsert({
    where: { id: 'seed_ph_plan_hr_quarter' },
    update: {},
    create: {
      id: 'seed_ph_plan_hr_quarter',
      merchantId: phMerchant.id,
      productId: prodHr.id,
      name: 'HR Business Quarterly',
      amount: new Prisma.Decimal('9600.00'),
      currency: 'BDT',
      interval: 'MONTH',
      intervalCount: 3,
      trialDays: 0,
      setupFee: new Prisma.Decimal('0.00'),
      isActive: true,
    },
  })

  // ── 5. Bangladeshi Customers (Programming Hero) ───────────
  const customerDefs = [
    {
      id: 'seed_ph_cus_1',
      name: 'Mahmudul Hasan',
      email: 'accounts@padmalogistics.bd',
      phone: '+880 1711-401001',
      company: 'Padma Logistics Ltd',
      billingAddress: 'House 42, Road 103, Gulshan 2, Dhaka 1212',
      vatNumber: 'BIN-002100451-0101',
    },
    {
      id: 'seed_ph_cus_2',
      name: 'Nusrat Chowdhury',
      email: 'finance@meghnaretail.com.bd',
      phone: '+880 1819-203040',
      company: 'Meghna Retail Group',
      billingAddress: 'Agrabad Commercial Area, Chattogram 4100',
      vatNumber: 'BIN-003344556-0202',
    },
    {
      id: 'seed_ph_cus_3',
      name: 'Kamrul Islam',
      email: 'billing@karnaphulitextiles.bd',
      phone: '+880 1715-889900',
      company: 'Karnaphuli Textiles Ltd',
      billingAddress: 'Plot 14, Sector 3, CEPZ, Chattogram',
      vatNumber: 'BIN-009876543-0103',
    },
    {
      id: 'seed_ph_cus_4',
      name: 'Sadia Afrin',
      email: 'admin@jamunaagrotech.bd',
      phone: '+880 1720-554433',
      company: 'Jamuna Agro Tech',
      billingAddress: 'Zindabazar Main Road, Sylhet 3100',
      vatNumber: null,
    },
    {
      id: 'seed_ph_cus_5',
      name: 'Rafiqul Alam',
      email: 'accounts@sundarbanscourier.com.bd',
      phone: '+880 1912-334411',
      company: 'Sundarbans Courier Service',
      billingAddress: 'Motijheel C/A, Dhaka 1000',
      vatNumber: 'BIN-007788991-0105',
    },
    {
      id: 'seed_ph_cus_6',
      name: 'Dr. Tasnim Jahan',
      email: 'billing@shaplahealth.bd',
      phone: '+880 1713-667788',
      company: 'Shapla Health Diagnostics',
      billingAddress: 'Mirpur 10 Circle, Dhaka 1216',
      vatNumber: null,
    },
    {
      id: 'seed_ph_cus_7',
      name: 'Imran Hossain',
      email: 'pay@chalanbeeldigital.bd',
      phone: '+880 1755-112233',
      company: 'Chalanbeel Digital Studio',
      billingAddress: 'Saheb Bazar, Boalia, Rajshahi 6100',
      vatNumber: null,
    },
    {
      id: 'seed_ph_cus_8',
      name: 'Shakib Al Mamun',
      email: 'ops@burigangafintech.bd',
      phone: '+880 1614-998877',
      company: 'Buriganga FinTech Labs',
      billingAddress: 'Sector 7, Uttara, Dhaka 1230',
      vatNumber: 'BIN-005511223-0108',
    },
  ]

  for (const c of customerDefs) {
    await prisma.customer.upsert({
      where: { id: c.id },
      update: {},
      create: { ...c, merchantId: phMerchant.id },
    })
  }

  // ── 6. Subscriptions & Events (Programming Hero) ──────────
  const subDefs = [
    {
      id: 'seed_ph_sub_1',
      customerId: 'seed_ph_cus_1',
      plan: planGrowth,
      status: 'ACTIVE' as const,
      startDate: daysAgo(95),
      currentPeriodStart: daysAgo(5),
      currentPeriodEnd: daysFromNow(25),
      nextBillingAt: daysFromNow(25),
      trialEnd: null,
      pausedAt: null,
      canceledAt: null,
      events: [
        { type: 'CREATED' as const, from: null, to: 'ACTIVE' as const, at: daysAgo(95) },
        { type: 'RENEWED' as const, from: 'ACTIVE' as const, to: 'ACTIVE' as const, at: daysAgo(65) },
        { type: 'RENEWED' as const, from: 'ACTIVE' as const, to: 'ACTIVE' as const, at: daysAgo(35) },
        { type: 'RENEWED' as const, from: 'ACTIVE' as const, to: 'ACTIVE' as const, at: daysAgo(5) },
      ],
    },
    {
      id: 'seed_ph_sub_2',
      customerId: 'seed_ph_cus_2',
      plan: planEnterprise,
      status: 'ACTIVE' as const,
      startDate: daysAgo(60),
      currentPeriodStart: daysAgo(60),
      currentPeriodEnd: daysFromNow(305),
      nextBillingAt: daysFromNow(305),
      trialEnd: null,
      pausedAt: null,
      canceledAt: null,
      events: [
        { type: 'CREATED' as const, from: null, to: 'ACTIVE' as const, at: daysAgo(60) },
        { type: 'ACTIVATED' as const, from: null, to: 'ACTIVE' as const, at: daysAgo(60) },
      ],
    },
    {
      id: 'seed_ph_sub_3',
      customerId: 'seed_ph_cus_3',
      plan: planHrQuarter,
      status: 'ACTIVE' as const,
      startDate: daysAgo(45),
      currentPeriodStart: daysAgo(45),
      currentPeriodEnd: daysFromNow(45),
      nextBillingAt: daysFromNow(45),
      trialEnd: null,
      pausedAt: null,
      canceledAt: null,
      events: [
        { type: 'CREATED' as const, from: null, to: 'ACTIVE' as const, at: daysAgo(45) },
      ],
    },
    {
      id: 'seed_ph_sub_4',
      customerId: 'seed_ph_cus_4',
      plan: planStarter,
      status: 'ACTIVE' as const,
      startDate: daysAgo(20),
      currentPeriodStart: daysAgo(20),
      currentPeriodEnd: daysFromNow(10),
      nextBillingAt: daysFromNow(10),
      trialEnd: null,
      pausedAt: null,
      canceledAt: null,
      events: [
        { type: 'CREATED' as const, from: null, to: 'ACTIVE' as const, at: daysAgo(20) },
      ],
    },
    {
      id: 'seed_ph_sub_5',
      customerId: 'seed_ph_cus_5',
      plan: planGrowth,
      status: 'PAST_DUE' as const,
      startDate: daysAgo(75),
      currentPeriodStart: daysAgo(15),
      currentPeriodEnd: daysFromNow(15),
      nextBillingAt: daysFromNow(15),
      trialEnd: null,
      pausedAt: null,
      canceledAt: null,
      events: [
        { type: 'CREATED' as const, from: null, to: 'ACTIVE' as const, at: daysAgo(75) },
        { type: 'RENEWED' as const, from: 'ACTIVE' as const, to: 'ACTIVE' as const, at: daysAgo(15) },
        { type: 'PAST_DUE' as const, from: 'ACTIVE' as const, to: 'PAST_DUE' as const, at: daysAgo(7) },
      ],
    },
    {
      id: 'seed_ph_sub_6',
      customerId: 'seed_ph_cus_6',
      plan: planHrTeam,
      status: 'PAST_DUE' as const,
      startDate: daysAgo(42),
      currentPeriodStart: daysAgo(12),
      currentPeriodEnd: daysFromNow(18),
      nextBillingAt: daysFromNow(18),
      trialEnd: null,
      pausedAt: null,
      canceledAt: null,
      events: [
        { type: 'CREATED' as const, from: null, to: 'ACTIVE' as const, at: daysAgo(42) },
        { type: 'PAST_DUE' as const, from: 'ACTIVE' as const, to: 'PAST_DUE' as const, at: daysAgo(4) },
      ],
    },
    {
      id: 'seed_ph_sub_7',
      customerId: 'seed_ph_cus_7',
      plan: planStarter,
      status: 'TRIALING' as const,
      startDate: daysAgo(4),
      currentPeriodStart: daysAgo(4),
      currentPeriodEnd: daysFromNow(10),
      nextBillingAt: daysFromNow(10),
      trialEnd: daysFromNow(10),
      pausedAt: null,
      canceledAt: null,
      events: [
        { type: 'CREATED' as const, from: null, to: 'TRIALING' as const, at: daysAgo(4) },
        { type: 'TRIAL_STARTED' as const, from: null, to: 'TRIALING' as const, at: daysAgo(4) },
      ],
    },
    {
      id: 'seed_ph_sub_8',
      customerId: 'seed_ph_cus_8',
      plan: planHrTeam,
      status: 'ACTIVE' as const,
      startDate: daysAgo(28),
      currentPeriodStart: daysAgo(28),
      currentPeriodEnd: daysFromNow(2),
      nextBillingAt: daysFromNow(2),
      trialEnd: null,
      pausedAt: null,
      canceledAt: null,
      events: [
        { type: 'CREATED' as const, from: null, to: 'ACTIVE' as const, at: daysAgo(28) },
      ],
    },
    {
      id: 'seed_ph_sub_9',
      customerId: 'seed_ph_cus_1',
      plan: planHrTeam,
      status: 'PAUSED' as const,
      startDate: daysAgo(110),
      currentPeriodStart: daysAgo(50),
      currentPeriodEnd: daysAgo(20),
      nextBillingAt: null,
      trialEnd: null,
      pausedAt: daysAgo(18),
      canceledAt: null,
      events: [
        { type: 'CREATED' as const, from: null, to: 'ACTIVE' as const, at: daysAgo(110) },
        { type: 'PAUSED' as const, from: 'ACTIVE' as const, to: 'PAUSED' as const, at: daysAgo(18) },
      ],
    },
    {
      id: 'seed_ph_sub_10',
      customerId: 'seed_ph_cus_4',
      plan: planGrowth,
      status: 'CANCELED' as const,
      startDate: daysAgo(85),
      currentPeriodStart: daysAgo(25),
      currentPeriodEnd: daysAgo(3),
      nextBillingAt: null,
      trialEnd: null,
      pausedAt: null,
      canceledAt: daysAgo(3),
      events: [
        { type: 'CREATED' as const, from: null, to: 'ACTIVE' as const, at: daysAgo(85) },
        { type: 'CANCELED' as const, from: 'ACTIVE' as const, to: 'CANCELED' as const, at: daysAgo(3) },
      ],
    },
  ]

  for (const s of subDefs) {
    const exists = await prisma.subscription.findUnique({ where: { id: s.id } })
    if (exists) continue

    await prisma.subscription.create({
      data: {
        id: s.id,
        merchantId: phMerchant.id,
        customerId: s.customerId,
        planId: s.plan.id,
        status: s.status,
        amount: s.plan.amount,
        currency: s.plan.currency,
        interval: s.plan.interval,
        intervalCount: s.plan.intervalCount,
        setupFee: s.plan.setupFee,
        startDate: s.startDate,
        trialEnd: s.trialEnd,
        currentPeriodStart: s.currentPeriodStart,
        currentPeriodEnd: s.currentPeriodEnd,
        billingAnchorDay: Math.min(28, s.startDate.getUTCDate()),
        nextBillingAt: s.nextBillingAt,
        pausedAt: s.pausedAt,
        canceledAt: s.canceledAt,
      },
    })

    for (const ev of s.events) {
      await prisma.subscriptionEvent.create({
        data: {
          merchantId: phMerchant.id,
          subscriptionId: s.id,
          type: ev.type,
          fromStatus: ev.from,
          toStatus: ev.to,
          occurredAt: ev.at,
        },
      })
    }
  }

  // ── 7. Invoices & Payments (Programming Hero) ─────────────
  const invoiceDefs = [
    {
      id: 'seed_ph_inv_1',
      number: 'PH-2026-0001',
      customerId: 'seed_ph_cus_1',
      subscriptionId: 'seed_ph_sub_1',
      status: 'PAID' as const,
      subtotal: '6000.00',
      vatAmount: '900.00',
      total: '6900.00',
      amountPaid: '6900.00',
      issuedAt: daysAgo(35),
      dueDate: daysAgo(28),
      paidAt: daysAgo(33),
      periodStart: daysAgo(35),
      periodEnd: daysAgo(5),
      lineDesc: 'Growth Monthly (Previous Cycle)',
      customer: customerDefs[0],
      payment: { amount: '6900.00', method: 'BKASH' as const, gateway: 'MANUAL' as const, ref: 'BKASH-88412A', at: daysAgo(33) },
    },
    {
      id: 'seed_ph_inv_2',
      number: 'PH-2026-0002',
      customerId: 'seed_ph_cus_2',
      subscriptionId: 'seed_ph_sub_2',
      status: 'PAID' as const,
      subtotal: '62500.00',
      vatAmount: '9375.00',
      total: '71875.00',
      amountPaid: '71875.00',
      issuedAt: daysAgo(60),
      dueDate: daysAgo(53),
      paidAt: daysAgo(58),
      periodStart: daysAgo(60),
      periodEnd: daysFromNow(305),
      lineDesc: 'Enterprise Annual + Setup Fee',
      customer: customerDefs[1],
      payment: { amount: '71875.00', method: 'BANK_TRANSFER' as const, gateway: 'MANUAL' as const, ref: 'BEFTN-2026-991', at: daysAgo(58) },
    },
    {
      id: 'seed_ph_inv_3',
      number: 'PH-2026-0003',
      customerId: 'seed_ph_cus_3',
      subscriptionId: 'seed_ph_sub_3',
      status: 'PAID' as const,
      subtotal: '9600.00',
      vatAmount: '1440.00',
      total: '11040.00',
      amountPaid: '11040.00',
      issuedAt: daysAgo(45),
      dueDate: daysAgo(38),
      paidAt: daysAgo(40),
      periodStart: daysAgo(45),
      periodEnd: daysFromNow(45),
      lineDesc: 'HR Business Quarterly',
      customer: customerDefs[2],
      payment: { amount: '11040.00', method: 'NAGAD' as const, gateway: 'MANUAL' as const, ref: 'NAGAD-55209B', at: daysAgo(40) },
    },
    {
      id: 'seed_ph_inv_4',
      number: 'PH-2026-0004',
      customerId: 'seed_ph_cus_4',
      subscriptionId: 'seed_ph_sub_4',
      status: 'PARTIALLY_PAID' as const,
      subtotal: '3000.00',
      vatAmount: '450.00',
      total: '3450.00',
      amountPaid: '1500.00',
      issuedAt: daysAgo(20),
      dueDate: daysAgo(13),
      paidAt: null,
      periodStart: daysAgo(20),
      periodEnd: daysFromNow(10),
      lineDesc: 'Starter Monthly + Setup Fee',
      customer: customerDefs[3],
      payment: { amount: '1500.00', method: 'BKASH' as const, gateway: 'MANUAL' as const, ref: 'BKASH-PART-104', at: daysAgo(15) },
    },
    {
      id: 'seed_ph_inv_5',
      number: 'PH-2026-0005',
      customerId: 'seed_ph_cus_5',
      subscriptionId: 'seed_ph_sub_5',
      status: 'OVERDUE' as const,
      subtotal: '6000.00',
      vatAmount: '900.00',
      total: '6900.00',
      amountPaid: '0.00',
      issuedAt: daysAgo(15),
      dueDate: daysAgo(8),
      paidAt: null,
      periodStart: daysAgo(15),
      periodEnd: daysFromNow(15),
      lineDesc: 'Growth Monthly Renewal',
      customer: customerDefs[4],
      payment: null,
    },
    {
      id: 'seed_ph_inv_6',
      number: 'PH-2026-0006',
      customerId: 'seed_ph_cus_6',
      subscriptionId: 'seed_ph_sub_6',
      status: 'OVERDUE' as const,
      subtotal: '3500.00',
      vatAmount: '525.00',
      total: '4025.00',
      amountPaid: '0.00',
      issuedAt: daysAgo(12),
      dueDate: daysAgo(5),
      paidAt: null,
      periodStart: daysAgo(12),
      periodEnd: daysFromNow(18),
      lineDesc: 'HR Team Monthly Renewal',
      customer: customerDefs[5],
      payment: null,
    },
    {
      id: 'seed_ph_inv_7',
      number: 'PH-2026-0007',
      customerId: 'seed_ph_cus_1',
      subscriptionId: 'seed_ph_sub_1',
      status: 'OPEN' as const,
      subtotal: '6000.00',
      vatAmount: '900.00',
      total: '6900.00',
      amountPaid: '0.00',
      issuedAt: daysAgo(2),
      dueDate: daysFromNow(5),
      paidAt: null,
      periodStart: daysAgo(5),
      periodEnd: daysFromNow(25),
      lineDesc: 'Growth Monthly (Current Cycle)',
      customer: customerDefs[0],
      payment: null,
    },
  ]

  for (const inv of invoiceDefs) {
    const existing = await prisma.invoice.findUnique({ where: { id: inv.id } })
    if (existing) continue

    await prisma.invoice.create({
      data: {
        id: inv.id,
        merchantId: phMerchant.id,
        customerId: inv.customerId,
        subscriptionId: inv.subscriptionId,
        number: inv.number,
        status: inv.status,
        periodStart: inv.periodStart,
        periodEnd: inv.periodEnd,
        currency: 'BDT',
        subtotal: new Prisma.Decimal(inv.subtotal),
        vatRate: new Prisma.Decimal('15.00'),
        vatAmount: new Prisma.Decimal(inv.vatAmount),
        total: new Prisma.Decimal(inv.total),
        amountPaid: new Prisma.Decimal(inv.amountPaid),
        billToName: inv.customer.name,
        billToEmail: inv.customer.email,
        billToCompany: inv.customer.company,
        billToAddress: inv.customer.billingAddress,
        billToVatNumber: inv.customer.vatNumber,
        issuedAt: inv.issuedAt,
        dueDate: inv.dueDate,
        paidAt: inv.paidAt,
        lineItems: {
          create: [
            {
              merchantId: phMerchant.id,
              description: inv.lineDesc,
              quantity: 1,
              unitAmount: new Prisma.Decimal(inv.subtotal),
              amount: new Prisma.Decimal(inv.subtotal),
              sortOrder: 0,
            },
          ],
        },
      },
    })

    if (inv.payment) {
      await prisma.payment.create({
        data: {
          merchantId: phMerchant.id,
          invoiceId: inv.id,
          amount: new Prisma.Decimal(inv.payment.amount),
          currency: 'BDT',
          method: inv.payment.method,
          gateway: inv.payment.gateway,
          status: 'SUCCEEDED',
          reference: inv.payment.ref,
          recordedById: adminLedgerly.id,
          paidAt: inv.payment.at,
        },
      })
    }
  }

  // ── 8. Seed Activity Logs (only if empty for PH merchant) ─
  const existingLogs = await prisma.activityLog.count({ where: { merchantId: phMerchant.id } })
  if (existingLogs === 0) {
    await prisma.activityLog.createMany({
      data: [
        {
          merchantId: phMerchant.id,
          actorUserId: ownerPh.id,
          action: 'merchant.create',
          entityType: 'Merchant',
          entityId: phMerchant.id,
          after: { name: phMerchant.name, defaultCurrency: 'BDT', vatRate: '15.00' },
          createdAt: daysAgo(95),
        },
        {
          merchantId: phMerchant.id,
          actorUserId: ownerPh.id,
          action: 'member.invite',
          entityType: 'Invitation',
          entityId: 'seed_ph_invite_1',
          after: { email: 'admin1@ledgerly.com', role: 'ADMIN' },
          createdAt: daysAgo(90),
        },
        {
          merchantId: phMerchant.id,
          actorUserId: adminLedgerly.id,
          action: 'payment.record_manual',
          entityType: 'Payment',
          entityId: 'seed_ph_inv_1',
          after: { method: 'BKASH', amount: '6900.00', currency: 'BDT', reference: 'BKASH-88412A' },
          createdAt: daysAgo(33),
        },
        {
          merchantId: phMerchant.id,
          actorUserId: adminLedgerly.id,
          action: 'payment.record_manual',
          entityType: 'Payment',
          entityId: 'seed_ph_inv_2',
          after: { method: 'BANK_TRANSFER', amount: '71875.00', currency: 'BDT', reference: 'BEFTN-2026-991' },
          createdAt: daysAgo(58),
        },
        {
          merchantId: phMerchant.id,
          actorUserId: adminLedgerly.id,
          action: 'payment.record_manual',
          entityType: 'Payment',
          entityId: 'seed_ph_inv_3',
          after: { method: 'NAGAD', amount: '11040.00', currency: 'BDT', reference: 'NAGAD-55209B' },
          createdAt: daysAgo(40),
        },
        {
          merchantId: phMerchant.id,
          actorUserId: null,
          action: 'subscription.past_due',
          entityType: 'Subscription',
          entityId: 'seed_ph_sub_5',
          before: { status: 'ACTIVE' },
          after: { status: 'PAST_DUE' },
          createdAt: daysAgo(7),
        },
      ],
    })
  }

  // ── 9. Second Merchant Data (Ledgerly Cloud Solutions BD) ─
  const lProd = await prisma.product.upsert({
    where: { id: 'seed_ldg_prod_1' },
    update: {},
    create: {
      id: 'seed_ldg_prod_1',
      merchantId: ledgerlyMerchant.id,
      name: 'Ledgerly Cloud ERP',
      description: 'VAT-ready billing and accounting software for Dhaka SMEs.',
      isActive: true,
    },
  })

  const lPlan = await prisma.plan.upsert({
    where: { id: 'seed_ldg_plan_1' },
    update: {},
    create: {
      id: 'seed_ldg_plan_1',
      merchantId: ledgerlyMerchant.id,
      productId: lProd.id,
      name: 'SME Pro Monthly',
      amount: new Prisma.Decimal('4000.00'),
      currency: 'BDT',
      interval: 'MONTH',
      intervalCount: 1,
      trialDays: 14,
      setupFee: new Prisma.Decimal('0.00'),
      isActive: true,
    },
  })

  const lCust = await prisma.customer.upsert({
    where: { id: 'seed_ldg_cus_1' },
    update: {},
    create: {
      id: 'seed_ldg_cus_1',
      merchantId: ledgerlyMerchant.id,
      name: 'Ashikur Rahman',
      email: 'finance@surmafoods.bd',
      phone: '+880 1711-909090',
      company: 'Surma Foods & Beverage',
      billingAddress: 'Amberkhana, Sylhet 3100',
    },
  })

  const lSub = await prisma.subscription.findUnique({ where: { id: 'seed_ldg_sub_1' } })
  if (!lSub) {
    await prisma.subscription.create({
      data: {
        id: 'seed_ldg_sub_1',
        merchantId: ledgerlyMerchant.id,
        customerId: lCust.id,
        planId: lPlan.id,
        status: 'ACTIVE',
        amount: lPlan.amount,
        currency: 'BDT',
        interval: 'MONTH',
        intervalCount: 1,
        setupFee: new Prisma.Decimal('0.00'),
        startDate: daysAgo(30),
        currentPeriodStart: daysAgo(30),
        currentPeriodEnd: daysFromNow(0),
        billingAnchorDay: Math.min(28, daysAgo(30).getUTCDate()),
        nextBillingAt: daysFromNow(0),
      },
    })
    await prisma.subscriptionEvent.create({
      data: {
        merchantId: ledgerlyMerchant.id,
        subscriptionId: 'seed_ldg_sub_1',
        type: 'CREATED',
        fromStatus: null,
        toStatus: 'ACTIVE',
        occurredAt: daysAgo(30),
      },
    })
    await prisma.invoice.create({
      data: {
        id: 'seed_ldg_inv_1',
        merchantId: ledgerlyMerchant.id,
        customerId: lCust.id,
        subscriptionId: 'seed_ldg_sub_1',
        number: 'LDG-2026-0001',
        status: 'OPEN',
        periodStart: daysAgo(30),
        periodEnd: daysFromNow(0),
        currency: 'BDT',
        subtotal: new Prisma.Decimal('4000.00'),
        vatRate: new Prisma.Decimal('15.00'),
        vatAmount: new Prisma.Decimal('600.00'),
        total: new Prisma.Decimal('4600.00'),
        amountPaid: new Prisma.Decimal('0.00'),
        billToName: lCust.name,
        billToEmail: lCust.email,
        billToCompany: lCust.company,
        billToAddress: lCust.billingAddress,
        issuedAt: daysAgo(3),
        dueDate: daysFromNow(4),
        lineItems: {
          create: [
            {
              merchantId: ledgerlyMerchant.id,
              description: 'SME Pro Monthly',
              quantity: 1,
              unitAmount: new Prisma.Decimal('4000.00'),
              amount: new Prisma.Decimal('4000.00'),
              sortOrder: 0,
            },
          ],
        },
      },
    })
  }

  console.log('Seed complete! Accounts created (password for all: Test@1234):')
  console.log('  - owner1@programminghero.com      (OWNER of Programming Hero, ADMIN of Ledgerly Cloud)')
  console.log('  - owner1@ledgerly.com             (OWNER of Ledgerly Cloud)')
  console.log('  - admin1@ledgerly.com             (ADMIN of Programming Hero)')
  console.log('  - platform_admin1@ledgerly.com    (PLATFORM_ADMIN + ADMIN of Programming Hero)')
}

main()
  .catch((err) => {
    console.error('Seed failed:', err)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
