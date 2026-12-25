import { Prisma, type Invoice, type Payment } from "../../../generated/prisma/client";
import { AppError } from "../../errors/AppError";
import { logActivity } from "../../utils/activityLog";
import { toStripeMinorUnits } from "../gateway/stripe-currency";
import type { VerifiedWebhookEvent } from "../gateway/gateway.interface";
import type { PaymentReceiptJob } from "./payment.interface";
import {
  activateSubscriptionAfterFullPayment,
  applyPaymentToInvoice,
  lockInvoiceForPayment,
  lockPayment,
} from "./payment.settlement";

export interface SettlementOutcome {
  merchantId: string | null;
  error: string | null;
  receipt?: PaymentReceiptJob;
}

const fail = (merchantId: string | null, error: string): SettlementOutcome => ({ merchantId, error });

const safeCode = (error: unknown): string => (error instanceof AppError ? error.code ?? "PAYMENT_ERROR" : "PAYMENT_ERROR");

async function bindSessionIfMissing(
  tx: Prisma.TransactionClient,
  payment: Payment,
  sessionId: string,
): Promise<void> {
  if (payment.gatewaySessionId) return;
  await tx.payment.update({
    where: { id: payment.id, merchantId: payment.merchantId },
    data: { gatewaySessionId: sessionId },
  });
  await logActivity(tx, {
    merchantId: payment.merchantId,
    action: "payment.session_attached",
    entityType: "Payment",
    entityId: payment.id,
    after: { gatewaySessionId: sessionId },
  });
}

async function settleSuccess(
  tx: Prisma.TransactionClient,
  event: VerifiedWebhookEvent,
  payment: Payment,
  invoice: Invoice,
  sessionId: string,
  paymentIntentId: string | null,
): Promise<SettlementOutcome> {
  if (payment.status === "SUCCEEDED") {
    await bindSessionIfMissing(tx, payment, sessionId);
    return { merchantId: payment.merchantId, error: null };
  }
  if (payment.status === "REFUNDED") {
    return fail(payment.merchantId, "PAYMENT_ALREADY_REFUNDED");
  }

  let updatedInvoice: Invoice;
  try {
    updatedInvoice = await applyPaymentToInvoice(tx, invoice, payment.amount, event.eventCreated);
  } catch (error) {
    if (!(error instanceof AppError)) throw error;

    // Stripe confirms the charge, but the invoice can no longer accept it. Keep the
    // successful payment and the webhook error for manual refund/reconciliation.
    await tx.payment.update({
      where: { id: payment.id, merchantId: payment.merchantId },
      data: {
        status: "SUCCEEDED",
        gatewaySessionId: sessionId,
        gatewayTxnId: paymentIntentId ?? payment.gatewayTxnId,
        paidAt: event.eventCreated,
        failureReason: null,
        note: `Stripe charge received but not applied to invoice: ${safeCode(error)}`,
      },
    });
    await logActivity(tx, {
      merchantId: payment.merchantId,
      actorUserId: null,
      action: "payment.succeeded_unapplied",
      entityType: "Payment",
      entityId: payment.id,
      before: { status: payment.status },
      after: { status: "SUCCEEDED", invoiceId: invoice.id, reason: safeCode(error) },
    });
    return fail(payment.merchantId, `PAYMENT_NOT_APPLIED:${safeCode(error)}`);
  }

  await tx.payment.update({
    where: { id: payment.id, merchantId: payment.merchantId },
    data: {
      status: "SUCCEEDED",
      gatewaySessionId: sessionId,
      gatewayTxnId: paymentIntentId ?? payment.gatewayTxnId,
      paidAt: event.eventCreated,
      failureReason: null,
    },
  });

  await logActivity(tx, {
    merchantId: payment.merchantId,
    actorUserId: null,
    action: "payment.succeeded",
    entityType: "Payment",
    entityId: payment.id,
    before: { status: payment.status },
    after: {
      status: "SUCCEEDED",
      invoiceId: invoice.id,
      amount: payment.amount.toFixed(2),
      currency: payment.currency.trim(),
      gatewayTxnId: paymentIntentId,
    },
  });
  await logActivity(tx, {
    merchantId: payment.merchantId,
    actorUserId: null,
    action: "invoice.payment_applied",
    entityType: "Invoice",
    entityId: invoice.id,
    before: { status: invoice.status, amountPaid: invoice.amountPaid.toFixed(2) },
    after: { status: updatedInvoice.status, amountPaid: updatedInvoice.amountPaid.toFixed(2) },
  });

  const activation = await activateSubscriptionAfterFullPayment(
    tx,
    updatedInvoice,
    payment.id,
    event.eventCreated,
  );
  if (activation) {
    await logActivity(tx, {
      merchantId: payment.merchantId,
      actorUserId: null,
      action: "subscription.payment_activated",
      entityType: "Subscription",
      entityId: activation.subscription.id,
      before: { status: "PAST_DUE" },
      after: { status: "ACTIVE", invoiceId: invoice.id, paymentId: payment.id },
    });
  }

  const recipient = invoice.billToEmail.trim();
  if (recipient) {
    const notification = await tx.notification.create({
      data: {
        merchantId: payment.merchantId,
        channel: "EMAIL",
        type: "PAYMENT_RECEIPT",
        recipient,
        status: "QUEUED",
        relatedEntityType: "Payment",
        relatedEntityId: payment.id,
      },
    });
    return {
      merchantId: payment.merchantId,
      error: null,
      receipt: { notificationId: notification.id, merchantId: payment.merchantId, paymentId: payment.id },
    };
  }

  return { merchantId: payment.merchantId, error: null };
}

async function settleFailure(
  tx: Prisma.TransactionClient,
  event: VerifiedWebhookEvent,
  payment: Payment,
  sessionId: string,
  paymentIntentId: string | null,
): Promise<SettlementOutcome> {
  if (payment.status === "SUCCEEDED" || payment.status === "REFUNDED") {
    await bindSessionIfMissing(tx, payment, sessionId);
    return { merchantId: payment.merchantId, error: null };
  }
  if (payment.status === "FAILED") {
    await bindSessionIfMissing(tx, payment, sessionId);
    return { merchantId: payment.merchantId, error: null };
  }

  await tx.payment.update({
    where: { id: payment.id, merchantId: payment.merchantId },
    data: {
      status: "FAILED",
      gatewaySessionId: sessionId,
      gatewayTxnId: paymentIntentId ?? payment.gatewayTxnId,
      failureReason: "STRIPE_ASYNC_PAYMENT_FAILED",
    },
  });
  await logActivity(tx, {
    merchantId: payment.merchantId,
    actorUserId: null,
    action: "payment.failed",
    entityType: "Payment",
    entityId: payment.id,
    before: { status: payment.status },
    after: { status: "FAILED", invoiceId: payment.invoiceId, reason: "STRIPE_ASYNC_PAYMENT_FAILED" },
  });
  return { merchantId: payment.merchantId, error: null };
}

/**
 * Applies a signature-verified, Stripe-retrieved Checkout Session inside the caller's
 * transaction. No gateway calls or email sending happen here.
 */
export async function settleVerifiedStripeEvent(
  tx: Prisma.TransactionClient,
  event: VerifiedWebhookEvent,
): Promise<SettlementOutcome> {
  const session = event.session;
  if (!session) return fail(null, "UNSUPPORTED_OR_MISSING_SESSION");

  const metadata = session.metadata;
  let payment = await tx.payment.findFirst({
    where: { gateway: "STRIPE", gatewaySessionId: session.id },
    include: { invoice: true },
  });

  if (!payment && metadata.paymentId) {
    const byMetadata = await tx.payment.findFirst({
      where: { id: metadata.paymentId, gateway: "STRIPE" },
      include: { invoice: true },
    });
    if (byMetadata) {
      if (
        metadata.invoiceId !== byMetadata.invoiceId ||
        metadata.merchantId !== byMetadata.merchantId ||
        (byMetadata.gatewaySessionId !== null && byMetadata.gatewaySessionId !== session.id)
      ) {
        return fail(null, "PAYMENT_METADATA_MISMATCH");
      }
      payment = byMetadata;
    }
  }
  if (!payment) return fail(null, "PAYMENT_NOT_FOUND");

  if (
    metadata.paymentId !== payment.id ||
    metadata.invoiceId !== payment.invoiceId ||
    metadata.merchantId !== payment.merchantId ||
    (payment.gatewaySessionId !== null && payment.gatewaySessionId !== session.id)
  ) {
    return fail(payment.merchantId, "PAYMENT_METADATA_MISMATCH");
  }

  // Lock order is always invoice, then payment, across checkout and settlement.
  const invoice = await lockInvoiceForPayment(tx, payment.merchantId, payment.invoiceId);
  if (!invoice) return fail(payment.merchantId, "INVOICE_NOT_FOUND");
  if (!(await lockPayment(tx, payment.merchantId, payment.id))) {
    return fail(payment.merchantId, "PAYMENT_NOT_FOUND");
  }
  payment = await tx.payment.findFirst({
    where: { id: payment.id, merchantId: payment.merchantId },
    include: { invoice: true },
  });
  if (!payment) return fail(null, "PAYMENT_NOT_FOUND");
  if (payment.gatewaySessionId !== null && payment.gatewaySessionId !== session.id) {
    return fail(payment.merchantId, "PAYMENT_METADATA_MISMATCH");
  }

  let expectedMinor: number;
  try {
    expectedMinor = toStripeMinorUnits(payment.amount.toFixed(2), payment.currency);
  } catch (error) {
    return fail(payment.merchantId, `UNSUPPORTED_PAYMENT_AMOUNT:${safeCode(error)}`);
  }

  if (
    session.amountTotal !== expectedMinor ||
    !session.currency ||
    session.currency !== payment.currency.trim().toUpperCase() ||
    invoice.currency.trim().toUpperCase() !== payment.currency.trim().toUpperCase()
  ) {
    return fail(payment.merchantId, "PAYMENT_AMOUNT_OR_CURRENCY_MISMATCH");
  }

  switch (event.eventType) {
    case "checkout.session.completed": {
      if (session.paymentStatus === "unpaid") {
        await bindSessionIfMissing(tx, payment, session.id);
        return { merchantId: payment.merchantId, error: null };
      }
      if (session.paymentStatus !== "paid") {
        return fail(payment.merchantId, "UNEXPECTED_PAYMENT_STATUS");
      }
      return settleSuccess(tx, event, payment, invoice, session.id, session.paymentIntentId);
    }
    case "checkout.session.async_payment_succeeded": {
      if (session.paymentStatus !== "paid") {
        return fail(payment.merchantId, "ASYNC_PAYMENT_NOT_CONFIRMED");
      }
      return settleSuccess(tx, event, payment, invoice, session.id, session.paymentIntentId);
    }
    case "checkout.session.async_payment_failed": {
      if (session.paymentStatus === "paid") {
        return fail(payment.merchantId, "CONFLICTING_FAILED_EVENT");
      }
      return settleFailure(tx, event, payment, session.id, session.paymentIntentId);
    }
    default:
      return fail(payment.merchantId, "UNSUPPORTED_EVENT");
  }
}
