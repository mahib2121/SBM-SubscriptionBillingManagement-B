// import { Prisma, type PrismaClient } from "@prisma/client";
// import { addDays } from "date-fns";
// import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
// import type { Transporter } from "nodemailer";
// import { AppError } from "../../shared/errors";
// import type { CreateInvoiceInput, InvoiceWithLines, ListQuery, Money, Party, Tx } from "./invoice.interface";
// import { calculateTotals, getInvoicePdf } from "./invoice.utils";

// const withLines = { lineItems: { orderBy: { position: "asc" as const } } };
// /* ------------------------------ Billing engine ------------------------------ */

// /**
//  * Called by the Billing Engine inside ITS transaction.
//  * Calling it twice for the same period returns the first invoice.
//  */
// export async function createInvoice(tx: Tx, input: CreateInvoiceInput) {
//   const { merchantId, subscriptionId, periodStart, periodEnd, now } = input;
//   if (input.lines.length === 0) throw new AppError(422, "EMPTY_INVOICE", "An invoice needs a line item");
//   if (periodEnd <= periodStart) throw new AppError(422, "INVALID_PERIOD", "periodEnd must be after periodStart");
//   if (input.lines.some((l) => !Number.isInteger(l.quantity) || l.quantity < 1 || new Prisma.Decimal(l.unitAmount).lt(0)))
//     throw new AppError(422, "INVALID_LINE", "Quantity must be a positive integer and price cannot be negative");

//   const subscription = await tx.subscription.findFirst({ where: { id: subscriptionId, merchantId } });
//   if (!subscription) throw new AppError(404, "SUBSCRIPTION_NOT_FOUND", "Subscription not found");

//   const existing = await tx.invoice.findFirst({
//     where: { merchantId, subscriptionId, periodStart },
//     include: withLines,
//   });
//   if (existing) return { invoice: existing, created: false };

//   const merchant = await tx.merchant.findUniqueOrThrow({ where: { id: merchantId } });
//   const customer = await tx.customer.findFirstOrThrow({
//     where: { id: subscription.customerId, merchantId },
//   });
//   const { items, subtotal, vatAmount, total } = calculateTotals(input.lines, merchant.vatRate);

//   // The upsert locks the counter row until commit, and a rollback undoes the increment
//   const year = Number(formatInTimeZone(now, merchant.timezone, "yyyy"));
//   const counter = await tx.invoiceCounter.upsert({
//     where: { merchantId_year: { merchantId, year } },
//     create: { merchantId, year, lastNumber: 1 },
//     update: { lastNumber: { increment: 1 } },
//   });
//   const number = `${merchant.invoicePrefix}-${year}-${String(counter.lastNumber).padStart(4, "0")}`;

//   const free = total.isZero();
//   const invoice = await tx.invoice.create({
//     data: {
//       merchantId,
//       subscriptionId,
//       customerId: customer.id,
//       number,
//       status: free ? "PAID" : "OPEN",
//       currency: input.currency,
//       periodStart,
//       periodEnd,
//       subtotal,
//       vatRate: merchant.vatRate,
//       vatAmount,
//       total,
//       issuedAt: now,
//       paidAt: free ? now : null,
//       dueDate: addDays(now, input.dueInDays ?? 7),
//       billFrom: { name: merchant.name, timezone: merchant.timezone },
//       billTo: {
//         name: customer.name,
//         email: customer.email,
//         company: customer.company,
//         billingAddress: customer.billingAddress,
//         vatNumber: customer.vatNumber,
//       },
//       lineItems: { create: items },
//     },
//     include: withLines,
//   });
//   return { invoice, created: true };
// }

// /** For the daily job. Returns subscription ids so the billing engine can set PAST_DUE. */
// export async function markOverdueInvoices(tx: Tx, merchantId: string, now: Date) {
//   const rows = await tx.$queryRaw<{ subscriptionId: string }[]>`
//     UPDATE "Invoice" SET "status" = 'OVERDUE'
//     WHERE "merchantId" = ${merchantId}
//       AND "status" IN ('OPEN', 'PARTIALLY_PAID')
//       AND "dueDate" < (${now.toISOString()}::timestamptz AT TIME ZONE 'UTC')
//     RETURNING "subscriptionId"`;
//   return [...new Set(rows.map((r) => r.subscriptionId))];
// }

// /* --------------------------------- Payments --------------------------------- */

// async function lockInvoice(tx: Tx, merchantId: string, id: string) {
//   await tx.$queryRaw`SELECT "id" FROM "Invoice" WHERE "id" = ${id} AND "merchantId" = ${merchantId} FOR UPDATE`;
//   const invoice = await tx.invoice.findFirst({ where: { id, merchantId }, include: withLines });
//   if (!invoice) throw new AppError(404, "INVOICE_NOT_FOUND", "Invoice not found");
//   return invoice;
// }

// const PAYABLE = ["OPEN", "PARTIALLY_PAID", "OVERDUE"];

// export function assertPayable(invoice: { status: string }) {
//   if (!PAYABLE.includes(invoice.status))
//     throw new AppError(409, "INVOICE_NOT_PAYABLE", `Cannot pay a ${invoice.status} invoice`);
// }

// /**
//  * Called by the Payments module inside the same transaction that inserts the Payment.
//  * Duplicate gateway callbacks must be stopped by Payments (WebhookEvent) before this.
//  */
// export async function applyPayment(tx: Tx, merchantId: string, id: string, amount: string | Money, paidAt: Date) {
//   const invoice = await lockInvoice(tx, merchantId, id);
//   assertPayable(invoice);
//   const value = new Prisma.Decimal(amount);
//   const balance = invoice.total.sub(invoice.amountPaid);
//   if (value.lte(0) || value.decimalPlaces() > 2)
//     throw new AppError(422, "INVALID_AMOUNT", "Amount must be positive with at most 2 decimals");
//   if (value.gt(balance))
//     throw new AppError(422, "OVERPAYMENT", `Amount is more than the balance ${balance.toFixed(2)}`);

//   const amountPaid = invoice.amountPaid.add(value);
//   const settled = amountPaid.eq(invoice.total);
//   return tx.invoice.update({
//     where: { id },
//     data: {
//       amountPaid,
//       // a part-paid overdue invoice stays OVERDUE, so reports keep counting it
//       status: settled ? "PAID" : invoice.status === "OVERDUE" ? "OVERDUE" : "PARTIALLY_PAID",
//       paidAt: settled ? paidAt : null,
//     },
//     include: withLines,
//   });
// }

// /* --------------------------------- Analytics -------------------------------- */

// export async function getOverdueTotal(db: PrismaClient | Tx, merchantId: string, currency: string) {
//   const { _sum } = await db.invoice.aggregate({
//     where: { merchantId, currency, status: "OVERDUE" },
//     _sum: { total: true, amountPaid: true },
//   });
//   return (_sum.total ?? new Prisma.Decimal(0)).sub(_sum.amountPaid ?? 0).toFixed(2);
// }

// /* -------------------------------- API reads --------------------------------- */

// export async function listInvoices(db: PrismaClient, merchantId: string, q: ListQuery) {
//   const where: Prisma.InvoiceWhereInput = {
//     merchantId,
//     status: q.status,
//     customerId: q.customerId,
//     subscriptionId: q.subscriptionId,
//   };
//   if (q.search) {
//     const contains = { contains: q.search, mode: "insensitive" as const };
//     where.OR = [{ number: contains }, { customer: { name: contains } }, { customer: { email: contains } }];
//   }
//   if (q.from || q.to) {
//     const { timezone } = await db.merchant.findUniqueOrThrow({ where: { id: merchantId } });
//     where.issuedAt = {
//       gte: q.from ? fromZonedTime(`${q.from}T00:00:00.000`, timezone) : undefined,
//       lte: q.to ? fromZonedTime(`${q.to}T23:59:59.999`, timezone) : undefined,
//     };
//   }
//   const [rows, total] = await Promise.all([
//     db.invoice.findMany({
//       where,
//       include: withLines,
//       orderBy: [{ issuedAt: "desc" }, { number: "desc" }],
//       skip: (q.page - 1) * q.limit,
//       take: q.limit,
//     }),
//     db.invoice.count({ where }),
//   ]);
//   return { rows, meta: { page: q.page, limit: q.limit, total, totalPages: Math.ceil(total / q.limit) } };
// }

// export async function getInvoice(db: PrismaClient | Tx, merchantId: string, id: string) {
//   const invoice = await db.invoice.findFirst({ where: { id, merchantId }, include: withLines });
//   if (!invoice) throw new AppError(404, "INVOICE_NOT_FOUND", "Invoice not found");
//   return invoice;
// }

// /* ----------------------------------- Void ----------------------------------- */

// export async function voidInvoice(db: PrismaClient, merchantId: string, id: string, actorUserId: string, reason: string) {
//   return db.$transaction(async (tx) => {
//     const invoice = await lockInvoice(tx, merchantId, id);
//     if (!["OPEN", "OVERDUE"].includes(invoice.status) || invoice.amountPaid.gt(0))
//       throw new AppError(409, "INVOICE_NOT_VOIDABLE", "Only an unpaid OPEN or OVERDUE invoice can be voided");
//     const updated = await tx.invoice.update({
//       where: { id },
//       data: { status: "VOID", voidedAt: new Date(), voidReason: reason },
//       include: withLines,
//     });
//     await tx.activityLog.create({
//       data: {
//         merchantId,
//         actorUserId,
//         action: "INVOICE_VOIDED",
//         entityType: "Invoice",
//         entityId: id,
//         before: { status: invoice.status },
//         after: { status: "VOID", reason },
//       },
//     });
//     return updated;
//   });
// }

// /* --------------------------------- Response --------------------------------- */

// export function toDto(i: InvoiceWithLines) {
//   return {
//     id: i.id,
//     number: i.number,
//     status: i.status,
//     subscriptionId: i.subscriptionId,
//     customerId: i.customerId,
//     customer: i.billTo,
//     currency: i.currency,
//     periodStart: i.periodStart,
//     periodEnd: i.periodEnd,
//     lineItems: i.lineItems.map((l) => ({
//       description: l.description,
//       quantity: l.quantity,
//       unitAmount: l.unitAmount.toFixed(2),
//       amount: l.amount.toFixed(2),
//     })),
//     subtotal: i.subtotal.toFixed(2),
//     vatRate: i.vatRate.toFixed(2),
//     vatAmount: i.vatAmount.toFixed(2),
//     total: i.total.toFixed(2),
//     amountPaid: i.amountPaid.toFixed(2),
//     amountDue: i.status === "VOID" ? "0.00" : i.total.sub(i.amountPaid).toFixed(2),
//     dueDate: i.dueDate,
//     issuedAt: i.issuedAt,
//     paidAt: i.paidAt,
//     voidedAt: i.voidedAt,
//     voidReason: i.voidReason,
//   };
// }

// /* ---------------------------------- Email ---------------------------------- */

// /** Used by POST /invoices/:id/send and by the worker after the billing job commits. */
// export async function sendInvoiceEmail(db: PrismaClient, mailer: Transporter, merchantId: string, id: string) {
//   const invoice = await getInvoice(db, merchantId, id);
//   if (["DRAFT", "VOID"].includes(invoice.status))
//     throw new AppError(409, "INVOICE_NOT_SENDABLE", `Cannot email a ${invoice.status} invoice`);

//   const to = invoice.billTo as unknown as Party;
//   const from = invoice.billFrom as unknown as Party;
//   const due = invoice.total.sub(invoice.amountPaid);
//   const link =
//     due.gt(0) && process.env.PAY_PAGE_URL ? `\n\nPay online: ${process.env.PAY_PAGE_URL}/${invoice.id}` : "";
//   const pdf = await getInvoicePdf(invoice);
//   const log = (status: "SENT" | "FAILED") =>
//     db.notification.create({
//       data: {
//         merchantId,
//         type: "INVOICE_EMAIL",
//         recipient: to.email!,
//         relatedEntity: `Invoice:${id}`,
//         status,
//         sentAt: status === "SENT" ? new Date() : null,
//       },
//     });

//   try {
//     await mailer.sendMail({
//       from: process.env.MAIL_FROM ?? "billing@example.com",
//       to: to.email,
//       subject: `Invoice ${invoice.number} from ${from.name}`,
//       text:
//         `Hello ${to.name},\n\nYour invoice ${invoice.number} is attached.\n` +
//         `Total: ${invoice.currency} ${invoice.total.toFixed(2)}\n` +
//         `Amount due: ${invoice.currency} ${due.toFixed(2)}\n` +
//         `Due date: ${formatInTimeZone(invoice.dueDate, from.timezone ?? "Asia/Dhaka", "d MMM yyyy")}` +
//         `${link}\n\n${from.name}`,
//       attachments: [{ filename: `${invoice.number}.pdf`, content: pdf, contentType: "application/pdf" }],
//     });
//   } catch (error) {
//     await log("FAILED");
//     console.error("Invoice email failed", error);
//     throw new AppError(502, "EMAIL_FAILED", "Could not send the email, try again");
//   }
//   await log("SENT");
//   return { sentTo: to.email };
// }

// export const InvoiceServices = {
//   createInvoice,
//   markOverdueInvoices,
//   applyPayment,
//   getOverdueTotal,
//   listInvoices,
//   getInvoice,
//   voidInvoice,
//   sendInvoiceEmail,
//   assertPayable,
//   toDto,
// };
import httpStatus from 'http-status'
import { AppError } from '../../errors/AppError'
import { Prisma } from '../../../generated/prisma/client'
import config from '../../config'
import { prisma } from '../../lib/prisma'
import { mailer } from '../../lib/mailer'
import { logActivity } from '../../utils/activityLog'
import { getNow } from '../../utils/clock'
import { money, TMoneyInput } from '../../utils/money'
import { paginationHelper } from '../../utils/pagination'
import { getZonedParts, zonedTimeToUtc } from '../../utils/timezone'
import {
  ICreateInvoiceInput,
  IInvoiceLineInput,
  PAYABLE_INVOICE_STATUSES,
  TInvoiceListQuery,
  TInvoiceWithLines,
} from './invoice.interface'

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

  /** Emails the invoice to the customer. Used by POST /invoices/:id/send; the worker can call it after billing commits. */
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

    try {
      await mailer.sendMail({
        to: invoice.billToEmail,
        subject: `Invoice ${invoice.number} from ${merchant.name}`,
        text: lines.join('\n\n'),
        html: lines.map(line => `<p>${escapeHtml(line)}</p>`).join(''),
      })
    } catch (error) {
      console.error('Invoice email failed', error)
      throw new AppError(httpStatus.BAD_GATEWAY, 'Could not send the email, try again', 'EMAIL_FAILED')
    }
    return { sentTo: invoice.billToEmail }
  },
}
