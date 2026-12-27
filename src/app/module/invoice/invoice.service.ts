import httpStatus from 'http-status'
import { AppError } from '../../errors/AppError'
import { Prisma } from '../../../generated/prisma/client'
import config from '../../config'
import { prisma } from '../../lib/prisma'
import { storage } from '../../lib/storage'
import { logActivity } from '../../utils/activityLog'
import { getNow } from '../../utils/clock'
import { money, TMoneyInput } from '../../utils/money'
import { paginationHelper } from '../../utils/pagination'
import { getZonedParts, zonedTimeToUtc } from '../../utils/timezone'
import { NotificationService } from '../notification/notification.service'
import {
  ICreateInvoiceInput,
  IInvoiceLineInput,
  PAYABLE_INVOICE_STATUSES,
  TInvoiceListQuery,
  TInvoiceWithLines,
} from './invoice.interface'
import { invoicePdfFilename, invoicePdfPathname, renderInvoicePdf } from './invoice.pdf'

type Tx = Prisma.TransactionClient

const notFound = () => new AppError(httpStatus.NOT_FOUND, 'Invoice not found', 'INVOICE_NOT_FOUND')

const withLines = { lineItems: { orderBy: { sortOrder: 'asc' } } } as const

/** The instant `days` local calendar days after `date`, at the same local time. */
const addLocalDays = (date: Date, days: number, timeZone: string) => {
  const local = getZonedParts(date, timeZone)
  return zonedTimeToUtc({ ...local, day: local.day + days }, timeZone)
}

/** Midnight at the start of a YYYY-MM-DD day in the given timezone. */
const startOfLocalDay = (day: string, timeZone: string) => {
  const [year, month, date] = day.split('-').map(Number)
  return zonedTimeToUtc({ year, month, day: date, hour: 0, minute: 0, second: 0, millisecond: 0 }, timeZone)
}

const formatLocalDate = (date: Date, timeZone: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone, day: 'numeric', month: 'short', year: 'numeric' }).format(date)

export const buildSubscriptionInvoiceLines = (opts: {
  planName: string
  periodStart: Date
  periodEnd: Date
  amount: Prisma.Decimal
  setupFee: Prisma.Decimal
  includeSetupFee: boolean
  timeZone: string
}): IInvoiceLineInput[] => {
  const range = `${formatLocalDate(opts.periodStart, opts.timeZone)} - ${formatLocalDate(opts.periodEnd, opts.timeZone)}`
  const lines: IInvoiceLineInput[] = [
    {
      description: `${opts.planName} (${range})`,
      quantity: 1,
      unitAmount: opts.amount,
    },
  ]
  if (opts.includeSetupFee && opts.setupFee.gt(0)) {
    lines.push({
      description: `${opts.planName} - Setup fee`,
      quantity: 1,
      unitAmount: opts.setupFee,
    })
  }
  return lines
}

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

const amountDue = (invoice: { status: string; total: Prisma.Decimal; amountPaid: Prisma.Decimal }) =>
  invoice.status === 'VOID' ? new Prisma.Decimal(0) : invoice.total.sub(invoice.amountPaid)

/** Money fields as "2500.00", plus the amount still owed. */
const toResponse = (invoice: TInvoiceWithLines) => money.formatDeep({ ...invoice, amountDue: amountDue(invoice) })

/**
 * Line amounts, subtotal, VAT and total. vatRate is a percentage (15 = 15%).
 * VAT is calculated once, on the subtotal, and rounded half up to 2 decimals.
 */
const calculateTotals = (lines: IInvoiceLineInput[], vatRate: TMoneyInput) => {
  const items = lines.map((line, sortOrder) => {
    const unitAmount = money.round(line.unitAmount)
    return { sortOrder, description: line.description, quantity: line.quantity, unitAmount, amount: unitAmount.mul(line.quantity) }
  })
  const subtotal = items.reduce((sum, item) => sum.add(item.amount), new Prisma.Decimal(0))
  const vatAmount = money.round(subtotal.mul(vatRate).div(100))
  return { items, subtotal, vatAmount, total: subtotal.add(vatAmount) }
}

/** Locks the invoice row until the transaction ends, then reads it. */
const lockInvoice = async (tx: Tx, merchantId: string, id: string) => {
  await tx.$queryRaw`SELECT "id" FROM "invoices" WHERE "id" = ${id} AND "merchantId" = ${merchantId} FOR UPDATE`
  const invoice = await tx.invoice.findFirst({ where: { id, merchantId }, include: withLines })
  if (!invoice) throw notFound()
  return invoice
}

/**
 * The invoice PDF. Reads the stored copy from Vercel Blob when there is one; otherwise renders
 * it, stores it and records its pathname in pdfKey. Without storage configured it is rendered
 * every time. A storage failure never blocks the download: the freshly rendered file is returned.
 * Runs outside any transaction, because it calls the storage service.
 */
const buildPdf = async (invoice: TInvoiceWithLines) => {
  if (invoice.status === 'DRAFT') {
    throw new AppError(httpStatus.CONFLICT, 'A DRAFT invoice has no PDF yet', 'INVOICE_NOT_ISSUED')
  }
  const filename = invoicePdfFilename(invoice)
  const pathname = invoicePdfPathname(invoice)

  if (storage.isEnabled() && invoice.pdfKey === pathname) {
    try {
      const stored = await storage.getFile(pathname)
      if (stored) return { filename, content: stored }
    } catch (error) {
      console.error('[invoice.pdf] Could not read the stored PDF, rendering it again', error)
    }
  }

  const seller = await prisma.merchant.findUniqueOrThrow({
    where: { id: invoice.merchantId },
    select: { name: true, email: true, phone: true, address: true, vatNumber: true, timezone: true },
  })
  const content = await renderInvoicePdf(invoice, seller)

  if (storage.isEnabled()) {
    try {
      await storage.putFile(pathname, content, 'application/pdf')
      await prisma.invoice.updateMany({
        where: { id: invoice.id, merchantId: invoice.merchantId },
        data: { pdfKey: pathname },
      })
    } catch (error) {
      console.error('[invoice.pdf] Could not store the PDF', error)
    }
  }
  return { filename, content }
}

const assertPayable = (invoice: { status: string }) => {
  if (!(PAYABLE_INVOICE_STATUSES as readonly string[]).includes(invoice.status)) {
    throw new AppError(httpStatus.CONFLICT, `Cannot pay a ${invoice.status} invoice`, 'INVOICE_NOT_PAYABLE')
  }
}

export const InvoiceService = {
  calculateTotals,
  assertPayable,

  /**
   * For the billing engine, inside ITS transaction. Calling it twice for the same
   * subscription period returns the first invoice with created: false.
   */
  async createInvoice(tx: Tx, input: ICreateInvoiceInput) {
    const { merchantId, subscriptionId, periodStart, periodEnd, now } = input
    if (input.lines.length === 0) throw new AppError(httpStatus.UNPROCESSABLE_ENTITY, 'An invoice needs a line item', 'EMPTY_INVOICE')
    if (periodEnd <= periodStart) throw new AppError(httpStatus.UNPROCESSABLE_ENTITY, 'periodEnd must be after periodStart', 'INVALID_PERIOD')
    if (input.lines.some(l => !Number.isInteger(l.quantity) || l.quantity < 1 || new Prisma.Decimal(l.unitAmount).lt(0))) {
      throw new AppError(httpStatus.UNPROCESSABLE_ENTITY, 'Quantity must be a positive integer and price cannot be negative', 'INVALID_LINE')
    }

    const subscription = await tx.subscription.findFirst({ where: { id: subscriptionId, merchantId } })
    if (!subscription) throw new AppError(httpStatus.NOT_FOUND, 'Subscription not found', 'SUBSCRIPTION_NOT_FOUND')

    const existing = await tx.invoice.findFirst({ where: { merchantId, subscriptionId, periodStart }, include: withLines })
    if (existing) return { invoice: existing, created: false }

    const customer = await tx.customer.findFirst({ where: { id: subscription.customerId, merchantId } })
    if (!customer) throw new AppError(httpStatus.NOT_FOUND, 'Customer not found', 'CUSTOMER_NOT_FOUND')

    // The increment locks the merchant row until commit, so two invoices never share a number,
    // and a rollback gives the number back.
    const merchant = await tx.merchant.update({
      where: { id: merchantId },
      data: { nextInvoiceSeq: { increment: 1 } },
      select: { nextInvoiceSeq: true, invoicePrefix: true, timezone: true, vatRate: true, invoiceDueDays: true },
    })
    const seq = merchant.nextInvoiceSeq - 1
    const year = getZonedParts(now, merchant.timezone).year
    const number = `${merchant.invoicePrefix}-${year}-${String(seq).padStart(4, '0')}`

    const { items, subtotal, vatAmount, total } = calculateTotals(input.lines, merchant.vatRate)
    const free = total.isZero()

    const invoice = await tx.invoice.create({
      data: {
        merchantId,
        subscriptionId,
        customerId: customer.id,
        number,
        status: free ? 'PAID' : 'OPEN',
        currency: input.currency,
        periodStart,
        periodEnd,
        subtotal,
        vatRate: merchant.vatRate,
        vatAmount,
        total,
        billToName: customer.name,
        billToEmail: customer.email,
        billToCompany: customer.company,
        billToAddress: customer.billingAddress,
        billToVatNumber: customer.vatNumber,
        issuedAt: now,
        paidAt: free ? now : null,
        dueDate: addLocalDays(now, input.dueInDays ?? merchant.invoiceDueDays, merchant.timezone),
        lineItems: { create: items.map(item => ({ ...item, merchantId })) },
      },
      include: withLines,
    })
    await logActivity(tx, {
      merchantId,
      actorUserId: input.actorUserId ?? null,
      action: 'invoice.create',
      entityType: 'Invoice',
      entityId: invoice.id,
      after: invoice,
    })
    return { invoice, created: true }
  },

  /** For the overdue job. Returns the affected subscription ids so the caller can set PAST_DUE. */
  async markOverdueInvoices(tx: Tx, merchantId: string, now: Date) {
    const rows = await tx.invoice.updateManyAndReturn({
      where: { merchantId, status: { in: ['OPEN', 'PARTIALLY_PAID'] }, dueDate: { lt: now } },
      data: { status: 'OVERDUE' },
      select: { subscriptionId: true },
    })
    return [...new Set(rows.map(row => row.subscriptionId))]
  },

  /**
   * For the payments module, inside the same transaction that inserts the Payment.
   * Duplicate gateway callbacks must be stopped by the payments module before this.
   */
  async applyPayment(tx: Tx, merchantId: string, id: string, amount: TMoneyInput, paidAt: Date) {
    const invoice = await lockInvoice(tx, merchantId, id)
    assertPayable(invoice)

    const value = new Prisma.Decimal(amount)
    if (value.lte(0) || value.decimalPlaces() > 2) {
      throw new AppError(httpStatus.UNPROCESSABLE_ENTITY, 'Amount must be positive with at most 2 decimals', 'INVALID_AMOUNT')
    }
    const balance = invoice.total.sub(invoice.amountPaid)
    if (value.gt(balance)) {
      throw new AppError(httpStatus.UNPROCESSABLE_ENTITY, `Amount is more than the balance ${money.format(balance)}`, 'OVERPAYMENT')
    }

    const amountPaid = invoice.amountPaid.add(value)
    const settled = amountPaid.eq(invoice.total)
    return tx.invoice.update({
      where: { id: invoice.id },
      data: {
        amountPaid,
        // A part-paid overdue invoice stays OVERDUE, so reports keep counting it.
        status: settled ? 'PAID' : invoice.status === 'OVERDUE' ? 'OVERDUE' : 'PARTIALLY_PAID',
        paidAt: settled ? paidAt : null,
      },
      include: withLines,
    })
  },

  async list(merchantId: string, query: TInvoiceListQuery) {
    const pagination = paginationHelper.getPagination(query)
    const where: Prisma.InvoiceWhereInput = { merchantId }
    if (query.status) where.status = query.status
    if (query.customerId) where.customerId = query.customerId
    if (query.subscriptionId) where.subscriptionId = query.subscriptionId
    if (query.search) {
      const contains = { contains: query.search, mode: 'insensitive' as const }
      where.OR = [{ number: contains }, { billToName: contains }, { billToEmail: contains }]
    }
    if (query.from || query.to) {
      const { timezone } = await prisma.merchant.findUniqueOrThrow({ where: { id: merchantId }, select: { timezone: true } })
      where.issuedAt = {
        gte: query.from ? startOfLocalDay(query.from, timezone) : undefined,
        lt: query.to ? addLocalDays(startOfLocalDay(query.to, timezone), 1, timezone) : undefined,
      }
    }
    const [data, total] = await prisma.$transaction([
      prisma.invoice.findMany({
        where,
        skip: pagination.skip,
        take: pagination.take,
        orderBy: [{ issuedAt: 'desc' }, { number: 'desc' }],
        include: withLines,
      }),
      prisma.invoice.count({ where }),
    ])
    return { data: data.map(toResponse), meta: paginationHelper.getMeta(pagination, total) }
  },

  async get(merchantId: string, id: string) {
    const invoice = await prisma.invoice.findFirst({ where: { id, merchantId }, include: withLines })
    if (!invoice) throw notFound()
    return toResponse(invoice)
  },

  /** The invoice PDF as a file. See buildPdf. */
  async getPdf(merchantId: string, id: string) {
    const invoice = await prisma.invoice.findFirst({ where: { id, merchantId }, include: withLines })
    if (!invoice) throw notFound()
    return buildPdf(invoice)
  },

  /** Only an unpaid OPEN or OVERDUE invoice can be voided. */
  async void(merchantId: string, actorUserId: string, id: string, reason: string) {
    return prisma.$transaction(async tx => {
      const before = await tx.invoice.findFirst({ where: { id, merchantId } })
      if (!before) throw notFound()

      const now = await getNow(merchantId, tx)
      // Conditional update, so a payment or a second void running at the same time cannot slip through.
      const { count } = await tx.invoice.updateMany({
        where: { id, merchantId, status: { in: ['OPEN', 'OVERDUE'] }, amountPaid: 0 },
        data: { status: 'VOID', voidedAt: now, voidReason: reason },
      })
      if (count === 0) {
        throw new AppError(httpStatus.CONFLICT, 'Only an unpaid OPEN or OVERDUE invoice can be voided', 'INVOICE_NOT_VOIDABLE')
      }

      const invoice = await tx.invoice.findFirstOrThrow({ where: { id, merchantId }, include: withLines })
      await logActivity(tx, { merchantId, actorUserId, action: 'invoice.void', entityType: 'Invoice', entityId: id, before, after: invoice })
      return toResponse(invoice)
    })
  },

  /** Emails the invoice to the customer. Used by POST /invoices/:id/send; the worker can call sendBestEffort after billing commits. */
  async send(merchantId: string, id: string) {
    const invoice = await prisma.invoice.findFirst({ where: { id, merchantId }, include: withLines })
    if (!invoice) throw notFound()
    if (invoice.status === 'DRAFT' || invoice.status === 'VOID') {
      throw new AppError(httpStatus.CONFLICT, `Cannot email a ${invoice.status} invoice`, 'INVOICE_NOT_SENDABLE')
    }
    const merchant = await prisma.merchant.findUniqueOrThrow({ where: { id: merchantId }, select: { name: true, timezone: true } })

    const due = amountDue(invoice)
    const payUrl = due.gt(0) && config.pay_page_url ? `${config.pay_page_url}/${invoice.payToken}` : null
    const lines = [
      `Hello ${invoice.billToName},`,
      `Here is invoice ${invoice.number} from ${merchant.name}.`,
      `Total: ${invoice.currency} ${money.format(invoice.total)}`,
      `Amount due: ${invoice.currency} ${money.format(due)}`,
      `Due date: ${formatLocalDate(invoice.dueDate, merchant.timezone)}`,
      ...(payUrl ? [`Pay online: ${payUrl}`] : []),
      merchant.name,
    ]

    const pdf = await buildPdf(invoice)
    try {
      await NotificationService.sendEmail({
        merchantId,
        type: 'INVOICE_ISSUED',
        recipient: invoice.billToEmail,
        relatedEntityType: 'Invoice',
        relatedEntityId: invoice.id,
        rethrowOnError: true,
        mail: {
          subject: `Invoice ${invoice.number} from ${merchant.name}`,
          text: lines.join('\n\n'),
          html: lines.map(line => `<p>${escapeHtml(line)}</p>`).join(''),
          attachments: [{ filename: pdf.filename, content: pdf.content, contentType: 'application/pdf' }],
        },
      })
    } catch (error) {
      console.error('Invoice email failed', error)
      throw new AppError(httpStatus.BAD_GATEWAY, 'Could not send the email, try again', 'EMAIL_FAILED')
    }
    return { sentTo: invoice.billToEmail }
  },

  /** Best-effort delivery after invoice creation or billing job commit. Never throws. */
  async sendBestEffort(merchantId: string, id: string) {
    try {
      const invoice = await prisma.invoice.findFirst({ where: { id, merchantId }, include: withLines })
      if (!invoice || invoice.status === 'DRAFT' || invoice.status === 'VOID') return
      const merchant = await prisma.merchant.findUnique({ where: { id: merchantId }, select: { name: true, timezone: true } })
      if (!merchant) return

      const due = amountDue(invoice)
      const payUrl = due.gt(0) && config.pay_page_url ? `${config.pay_page_url}/${invoice.payToken}` : null
      const lines = [
        `Hello ${invoice.billToName},`,
        `Here is invoice ${invoice.number} from ${merchant.name}.`,
        `Total: ${invoice.currency} ${money.format(invoice.total)}`,
        `Amount due: ${invoice.currency} ${money.format(due)}`,
        `Due date: ${formatLocalDate(invoice.dueDate, merchant.timezone)}`,
        ...(payUrl ? [`Pay online: ${payUrl}`] : []),
        merchant.name,
      ]

      const pdf = await buildPdf(invoice)
      await NotificationService.sendEmail({
        merchantId,
        type: 'INVOICE_ISSUED',
        recipient: invoice.billToEmail,
        relatedEntityType: 'Invoice',
        relatedEntityId: invoice.id,
        rethrowOnError: false,
        mail: {
          subject: `Invoice ${invoice.number} from ${merchant.name}`,
          text: lines.join('\n\n'),
          html: lines.map(line => `<p>${escapeHtml(line)}</p>`).join(''),
          attachments: [{ filename: pdf.filename, content: pdf.content, contentType: 'application/pdf' }],
        },
      })
    } catch (error) {
      console.error('[invoice.sendBestEffort] Failed to deliver invoice email', error)
    }
  },
}
