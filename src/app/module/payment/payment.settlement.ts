import { Prisma, type Invoice, type Subscription } from "../../../generated/prisma/client";
import { AppError } from "../../errors/AppError";

export const PAYABLE_INVOICE_STATUSES = ["OPEN", "PARTIALLY_PAID", "OVERDUE"] as const;
export const UNPAID_INVOICE_STATUSES = ["OPEN", "PARTIALLY_PAID", "OVERDUE"] as const;

/** Explicit limits keep multi-row payment transactions from failing on slow links while still bounding locks. */
export const PAYMENT_TX_OPTIONS = { maxWait: 10_000, timeout: 20_000 } as const;

export const payableBalance = (invoice: Pick<Invoice, "total" | "amountPaid">): Prisma.Decimal =>
  invoice.total.sub(invoice.amountPaid);

/** Locks the invoice row and loads it scoped to the merchant. Returns null if not found. */
export async function lockInvoiceForPayment(
  tx: Prisma.TransactionClient,
  merchantId: string,
  invoiceId: string,
): Promise<Invoice | null> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "invoices"
    WHERE "id" = ${invoiceId} AND "merchantId" = ${merchantId}
    FOR UPDATE
  `;
  if (rows.length === 0) return null;
  return tx.invoice.findFirst({ where: { id: invoiceId, merchantId } });
}

/** Locks a payment row after the invoice lock has been acquired. */
export async function lockPayment(
  tx: Prisma.TransactionClient,
  merchantId: string,
  paymentId: string,
): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "payments"
    WHERE "id" = ${paymentId} AND "merchantId" = ${merchantId}
    FOR UPDATE
  `;
  return rows.length > 0;
}

export function assertInvoicePayable(invoice: Invoice): void {
  if (!(PAYABLE_INVOICE_STATUSES as readonly string[]).includes(invoice.status)) {
    throw new AppError(409, `Cannot pay a ${invoice.status} invoice`, "INVOICE_NOT_PAYABLE");
  }
  if (payableBalance(invoice).lte(0)) {
    throw new AppError(409, "Invoice has no remaining balance", "INVOICE_NOT_PAYABLE");
  }
}

/** Validates a settlement amount without changing the invoice. */
export function validateSettlementAmount(invoice: Invoice, amount: Prisma.Decimal): void {
  if (!amount.isFinite() || amount.lte(0) || amount.decimalPlaces() > 2) {
    throw new AppError(422, "Payment amount must be positive with at most 2 decimals", "INVALID_AMOUNT");
  }
  const balance = payableBalance(invoice);
  if (amount.gt(balance)) {
    throw new AppError(422, `Payment exceeds the invoice balance of ${balance.toFixed(2)}`, "OVERPAYMENT");
  }
}

/**
 * Applies a payment to an already-locked invoice. Only payment-related fields are touched.
 * The caller must have locked the invoice in this transaction.
 */
export async function applyPaymentToInvoice(
  tx: Prisma.TransactionClient,
  invoice: Invoice,
  amount: Prisma.Decimal,
  paidAt: Date,
): Promise<Invoice> {
  assertInvoicePayable(invoice);
  validateSettlementAmount(invoice, amount);

  const amountPaid = invoice.amountPaid.add(amount);
  const settled = amountPaid.eq(invoice.total);
  const status = settled
    ? "PAID"
    : invoice.status === "OVERDUE"
      ? "OVERDUE"
      : "PARTIALLY_PAID";

  return tx.invoice.update({
    where: { id: invoice.id, merchantId: invoice.merchantId },
    data: {
      amountPaid,
      status,
      ...(settled ? { paidAt } : {}),
    },
  });
}

export interface SubscriptionActivation {
  subscription: Subscription;
}

/**
 * Locks the subscription row before checking sibling invoices, so concurrent settlements
 * for the same subscription serialize instead of both observing the other as unpaid.
 */
async function lockSubscriptionForPayment(
  tx: Prisma.TransactionClient,
  merchantId: string,
  subscriptionId: string,
): Promise<Subscription | null> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "subscriptions"
    WHERE "id" = ${subscriptionId} AND "merchantId" = ${merchantId}
    FOR UPDATE
  `;
  if (rows.length === 0) return null;
  return tx.subscription.findFirst({ where: { id: subscriptionId, merchantId } });
}

/**
 * Activates a PAST_DUE subscription only after full payment and only when no other
 * invoice for that subscription is still unpaid. Other statuses are never changed.
 */
export async function activateSubscriptionAfterFullPayment(
  tx: Prisma.TransactionClient,
  invoice: Invoice,
  paymentId: string,
  occurredAt: Date,
): Promise<SubscriptionActivation | null> {
  if (invoice.status !== "PAID") return null;

  const subscription = await lockSubscriptionForPayment(
    tx,
    invoice.merchantId,
    invoice.subscriptionId,
  );
  if (!subscription || subscription.status !== "PAST_DUE") return null;

  const otherUnpaid = await tx.invoice.count({
    where: {
      merchantId: invoice.merchantId,
      subscriptionId: subscription.id,
      id: { not: invoice.id },
      status: { in: [...UNPAID_INVOICE_STATUSES] },
    },
  });
  if (otherUnpaid > 0) return null;

  const changed = await tx.subscription.updateMany({
    where: { id: subscription.id, merchantId: invoice.merchantId, status: "PAST_DUE" },
    data: { status: "ACTIVE" },
  });
  if (changed.count !== 1) return null;

  await tx.subscriptionEvent.create({
    data: {
      merchantId: invoice.merchantId,
      subscriptionId: subscription.id,
      type: "ACTIVATED",
      fromStatus: "PAST_DUE",
      toStatus: "ACTIVE",
      occurredAt,
      meta: { invoiceId: invoice.id, paymentId },
    },
  });

  return { subscription: { ...subscription, status: "ACTIVE" } };
}
