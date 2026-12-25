import { Prisma, type PrismaClient } from "@prisma/client";
import { addDays } from "date-fns";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import type { Transporter } from "nodemailer";
import { AppError } from "../../shared/errors";
import type { CreateInvoiceInput, InvoiceWithLines, ListQuery, Money, Party, Tx } from "./invoice.interface";
import { calculateTotals, getInvoicePdf } from "./invoice.utils";

const withLines = { lineItems: { orderBy: { position: "asc" as const } } };
/* ------------------------------ Billing engine ------------------------------ */

/**
 * Called by the Billing Engine inside ITS transaction.
 * Calling it twice for the same period returns the first invoice.
 */
export async function createInvoice(tx: Tx, input: CreateInvoiceInput) {
  const { merchantId, subscriptionId, periodStart, periodEnd, now } = input;
  if (input.lines.length === 0) throw new AppError(422, "EMPTY_INVOICE", "An invoice needs a line item");
  if (periodEnd <= periodStart) throw new AppError(422, "INVALID_PERIOD", "periodEnd must be after periodStart");
  if (input.lines.some((l) => !Number.isInteger(l.quantity) || l.quantity < 1 || new Prisma.Decimal(l.unitAmount).lt(0)))
    throw new AppError(422, "INVALID_LINE", "Quantity must be a positive integer and price cannot be negative");

  const subscription = await tx.subscription.findFirst({ where: { id: subscriptionId, merchantId } });
  if (!subscription) throw new AppError(404, "SUBSCRIPTION_NOT_FOUND", "Subscription not found");

  const existing = await tx.invoice.findFirst({
    where: { merchantId, subscriptionId, periodStart },
    include: withLines,
  });
  if (existing) return { invoice: existing, created: false };

  const merchant = await tx.merchant.findUniqueOrThrow({ where: { id: merchantId } });
  const customer = await tx.customer.findFirstOrThrow({
    where: { id: subscription.customerId, merchantId },
  });
  const { items, subtotal, vatAmount, total } = calculateTotals(input.lines, merchant.vatRate);

  // The upsert locks the counter row until commit, and a rollback undoes the increment
  const year = Number(formatInTimeZone(now, merchant.timezone, "yyyy"));
  const counter = await tx.invoiceCounter.upsert({
    where: { merchantId_year: { merchantId, year } },
    create: { merchantId, year, lastNumber: 1 },
    update: { lastNumber: { increment: 1 } },
  });
  const number = `${merchant.invoicePrefix}-${year}-${String(counter.lastNumber).padStart(4, "0")}`;

  const free = total.isZero();
  const invoice = await tx.invoice.create({
    data: {
      merchantId,
      subscriptionId,
      customerId: customer.id,
      number,
      status: free ? "PAID" : "OPEN",
      currency: input.currency,
      periodStart,
      periodEnd,
      subtotal,
      vatRate: merchant.vatRate,
      vatAmount,
      total,
      issuedAt: now,
      paidAt: free ? now : null,
      dueDate: addDays(now, input.dueInDays ?? 7),
      billFrom: { name: merchant.name, timezone: merchant.timezone },
      billTo: {
        name: customer.name,
        email: customer.email,
        company: customer.company,
        billingAddress: customer.billingAddress,
        vatNumber: customer.vatNumber,
      },
      lineItems: { create: items },
    },
    include: withLines,
  });
  return { invoice, created: true };
}

/** For the daily job. Returns subscription ids so the billing engine can set PAST_DUE. */
export async function markOverdueInvoices(tx: Tx, merchantId: string, now: Date) {
  const rows = await tx.$queryRaw<{ subscriptionId: string }[]>`
    UPDATE "Invoice" SET "status" = 'OVERDUE'
    WHERE "merchantId" = ${merchantId}
      AND "status" IN ('OPEN', 'PARTIALLY_PAID')
      AND "dueDate" < (${now.toISOString()}::timestamptz AT TIME ZONE 'UTC')
    RETURNING "subscriptionId"`;
  return [...new Set(rows.map((r) => r.subscriptionId))];
}

/* --------------------------------- Payments --------------------------------- */

async function lockInvoice(tx: Tx, merchantId: string, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "Invoice" WHERE "id" = ${id} AND "merchantId" = ${merchantId} FOR UPDATE`;
  const invoice = await tx.invoice.findFirst({ where: { id, merchantId }, include: withLines });
  if (!invoice) throw new AppError(404, "INVOICE_NOT_FOUND", "Invoice not found");
  return invoice;
}

const PAYABLE = ["OPEN", "PARTIALLY_PAID", "OVERDUE"];

export function assertPayable(invoice: { status: string }) {
  if (!PAYABLE.includes(invoice.status))
    throw new AppError(409, "INVOICE_NOT_PAYABLE", `Cannot pay a ${invoice.status} invoice`);
}

/**
 * Called by the Payments module inside the same transaction that inserts the Payment.
 * Duplicate gateway callbacks must be stopped by Payments (WebhookEvent) before this.
 */
export async function applyPayment(tx: Tx, merchantId: string, id: string, amount: string | Money, paidAt: Date) {
  const invoice = await lockInvoice(tx, merchantId, id);
  assertPayable(invoice);
  const value = new Prisma.Decimal(amount);
  const balance = invoice.total.sub(invoice.amountPaid);
  if (value.lte(0) || value.decimalPlaces() > 2)
    throw new AppError(422, "INVALID_AMOUNT", "Amount must be positive with at most 2 decimals");
  if (value.gt(balance))
    throw new AppError(422, "OVERPAYMENT", `Amount is more than the balance ${balance.toFixed(2)}`);

  const amountPaid = invoice.amountPaid.add(value);
  const settled = amountPaid.eq(invoice.total);
  return tx.invoice.update({
    where: { id },
    data: {
      amountPaid,
      // a part-paid overdue invoice stays OVERDUE, so reports keep counting it
      status: settled ? "PAID" : invoice.status === "OVERDUE" ? "OVERDUE" : "PARTIALLY_PAID",
      paidAt: settled ? paidAt : null,
    },
    include: withLines,
  });
}

/* --------------------------------- Analytics -------------------------------- */

export async function getOverdueTotal(db: PrismaClient | Tx, merchantId: string, currency: string) {
  const { _sum } = await db.invoice.aggregate({
    where: { merchantId, currency, status: "OVERDUE" },
    _sum: { total: true, amountPaid: true },
  });
  return (_sum.total ?? new Prisma.Decimal(0)).sub(_sum.amountPaid ?? 0).toFixed(2);
}

/* -------------------------------- API reads --------------------------------- */

export async function listInvoices(db: PrismaClient, merchantId: string, q: ListQuery) {
  const where: Prisma.InvoiceWhereInput = {
    merchantId,
    status: q.status,
    customerId: q.customerId,
    subscriptionId: q.subscriptionId,
  };
  if (q.search) {
    const contains = { contains: q.search, mode: "insensitive" as const };
    where.OR = [{ number: contains }, { customer: { name: contains } }, { customer: { email: contains } }];
  }
  if (q.from || q.to) {
    const { timezone } = await db.merchant.findUniqueOrThrow({ where: { id: merchantId } });
    where.issuedAt = {
      gte: q.from ? fromZonedTime(`${q.from}T00:00:00.000`, timezone) : undefined,
      lte: q.to ? fromZonedTime(`${q.to}T23:59:59.999`, timezone) : undefined,
    };
  }
  const [rows, total] = await Promise.all([
    db.invoice.findMany({
      where,
      include: withLines,
      orderBy: [{ issuedAt: "desc" }, { number: "desc" }],
      skip: (q.page - 1) * q.limit,
      take: q.limit,
    }),
    db.invoice.count({ where }),
  ]);
  return { rows, meta: { page: q.page, limit: q.limit, total, totalPages: Math.ceil(total / q.limit) } };
}

export async function getInvoice(db: PrismaClient | Tx, merchantId: string, id: string) {
  const invoice = await db.invoice.findFirst({ where: { id, merchantId }, include: withLines });
  if (!invoice) throw new AppError(404, "INVOICE_NOT_FOUND", "Invoice not found");
  return invoice;
}

/* ----------------------------------- Void ----------------------------------- */

export async function voidInvoice(db: PrismaClient, merchantId: string, id: string, actorUserId: string, reason: string) {
  return db.$transaction(async (tx) => {
    const invoice = await lockInvoice(tx, merchantId, id);
    if (!["OPEN", "OVERDUE"].includes(invoice.status) || invoice.amountPaid.gt(0))
      throw new AppError(409, "INVOICE_NOT_VOIDABLE", "Only an unpaid OPEN or OVERDUE invoice can be voided");
    const updated = await tx.invoice.update({
      where: { id },
      data: { status: "VOID", voidedAt: new Date(), voidReason: reason },
      include: withLines,
    });
    await tx.activityLog.create({
      data: {
        merchantId,
        actorUserId,
        action: "INVOICE_VOIDED",
        entityType: "Invoice",
        entityId: id,
        before: { status: invoice.status },
        after: { status: "VOID", reason },
      },
    });
    return updated;
  });
}

/* --------------------------------- Response --------------------------------- */

export function toDto(i: InvoiceWithLines) {
  return {
    id: i.id,
    number: i.number,
    status: i.status,
    subscriptionId: i.subscriptionId,
    customerId: i.customerId,
    customer: i.billTo,
    currency: i.currency,
    periodStart: i.periodStart,
    periodEnd: i.periodEnd,
    lineItems: i.lineItems.map((l) => ({
      description: l.description,
      quantity: l.quantity,
      unitAmount: l.unitAmount.toFixed(2),
      amount: l.amount.toFixed(2),
    })),
    subtotal: i.subtotal.toFixed(2),
    vatRate: i.vatRate.toFixed(2),
    vatAmount: i.vatAmount.toFixed(2),
    total: i.total.toFixed(2),
    amountPaid: i.amountPaid.toFixed(2),
    amountDue: i.status === "VOID" ? "0.00" : i.total.sub(i.amountPaid).toFixed(2),
    dueDate: i.dueDate,
    issuedAt: i.issuedAt,
    paidAt: i.paidAt,
    voidedAt: i.voidedAt,
    voidReason: i.voidReason,
  };
}

/* ---------------------------------- Email ---------------------------------- */

/** Used by POST /invoices/:id/send and by the worker after the billing job commits. */
export async function sendInvoiceEmail(db: PrismaClient, mailer: Transporter, merchantId: string, id: string) {
  const invoice = await getInvoice(db, merchantId, id);
  if (["DRAFT", "VOID"].includes(invoice.status))
    throw new AppError(409, "INVOICE_NOT_SENDABLE", `Cannot email a ${invoice.status} invoice`);

  const to = invoice.billTo as unknown as Party;
  const from = invoice.billFrom as unknown as Party;
  const due = invoice.total.sub(invoice.amountPaid);
  const link =
    due.gt(0) && process.env.PAY_PAGE_URL ? `\n\nPay online: ${process.env.PAY_PAGE_URL}/${invoice.id}` : "";
  const pdf = await getInvoicePdf(invoice);
  const log = (status: "SENT" | "FAILED") =>
    db.notification.create({
      data: {
        merchantId,
        type: "INVOICE_EMAIL",
        recipient: to.email!,
        relatedEntity: `Invoice:${id}`,
        status,
        sentAt: status === "SENT" ? new Date() : null,
      },
    });

  try {
    await mailer.sendMail({
      from: process.env.MAIL_FROM ?? "billing@example.com",
      to: to.email,
      subject: `Invoice ${invoice.number} from ${from.name}`,
      text:
        `Hello ${to.name},\n\nYour invoice ${invoice.number} is attached.\n` +
        `Total: ${invoice.currency} ${invoice.total.toFixed(2)}\n` +
        `Amount due: ${invoice.currency} ${due.toFixed(2)}\n` +
        `Due date: ${formatInTimeZone(invoice.dueDate, from.timezone ?? "Asia/Dhaka", "d MMM yyyy")}` +
        `${link}\n\n${from.name}`,
      attachments: [{ filename: `${invoice.number}.pdf`, content: pdf, contentType: "application/pdf" }],
    });
  } catch (error) {
    await log("FAILED");
    console.error("Invoice email failed", error);
    throw new AppError(502, "EMAIL_FAILED", "Could not send the email, try again");
  }
  await log("SENT");
  return { sentTo: to.email };
}

export const InvoiceServices = {
  createInvoice,
  markOverdueInvoices,
  applyPayment,
  getOverdueTotal,
  listInvoices,
  getInvoice,
  voidInvoice,
  sendInvoiceEmail,
  assertPayable,
  toDto,
};
