import { Prisma, type Invoice, type Payment, type PaymentStatus, type Subscription } from "../../../generated/prisma/client";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../errors/AppError";
import { logActivity } from "../../utils/activityLog";
import { getNow } from "../../utils/clock";
import { paginationHelper } from "../../utils/pagination";
import { zonedTimeToUtc } from "../../utils/timezone";
import type {
  PaymentGatewayAdapter,
  VerifiedCheckoutSession,
  VerifiedWebhookEvent,
} from "../gateway/gateway.interface";
import { getStripeGateway } from "../gateway/gateway.service";
import { toStripeMinorUnits } from "../gateway/stripe-currency";
import { NotificationService } from "../notification/notification.service";
import { settleVerifiedStripeEvent } from "./payment.event";
import { deliverPaymentReceipt } from "./payment.receipt";
import type {
  CreatePayLinkInput,
  PaymentListQuery,
  PaymentWithInvoice,
  PayLinkResult,
  RecordManualPaymentInput,
  RecordManualPaymentResult,
} from "./payment.interface";
import {
  activateSubscriptionAfterFullPayment,
  applyPaymentToInvoice,
  assertInvoicePayable,
  lockInvoiceForPayment,
  payableBalance,
  PAYMENT_TX_OPTIONS,
  validateSettlementAmount,
} from "./payment.settlement";

type Reservation = { payment: PaymentWithInvoice; keyOwned: boolean };

const paymentTx = { invoice: true } as const;
const isUniqueError = (error: unknown): error is Prisma.PrismaClientKnownRequestError =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

const gatewayUnavailable = (): AppError =>
  new AppError(502, "The payment gateway is temporarily unavailable", "PAYMENT_GATEWAY_ERROR");

const assertSessionMatchesPayment = (payment: Payment, session: VerifiedCheckoutSession): void => {
  const metadata = session.metadata;
  if (
    session.id !== payment.gatewaySessionId ||
    metadata.paymentId !== payment.id ||
    metadata.invoiceId !== payment.invoiceId ||
    metadata.merchantId !== payment.merchantId ||
    session.amountTotal !== toStripeMinorUnits(payment.amount.toFixed(2), payment.currency) ||
    session.currency !== payment.currency.trim().toUpperCase()
  ) {
    throw new AppError(502, "Checkout session does not match the stored payment", "PAYMENT_GATEWAY_MISMATCH");
  }
};

async function reserveAttempt(input: CreatePayLinkInput): Promise<Reservation> {
  const run = () =>
    prisma.$transaction(async (tx): Promise<Reservation> => {
      if (input.idempotencyKey) {
        const byKey = await tx.payment.findUnique({
          where: { merchantId_idempotencyKey: { merchantId: input.merchantId, idempotencyKey: input.idempotencyKey } },
          include: paymentTx,
        });
        if (byKey) {
          if (byKey.gateway !== "STRIPE" || byKey.invoiceId !== input.invoiceId) {
            throw new AppError(409, "Idempotency-Key was already used for another payment", "IDEMPOTENCY_KEY_CONFLICT");
          }
          return { payment: byKey, keyOwned: true };
        }
      }

      const invoice = await lockInvoiceForPayment(tx, input.merchantId, input.invoiceId);
      if (!invoice) throw new AppError(404, "Invoice not found", "INVOICE_NOT_FOUND");
      assertInvoicePayable(invoice);

      const balance = payableBalance(invoice);
      // Fail before creating a payment attempt if Stripe cannot charge this currency.
      toStripeMinorUnits(balance.toFixed(2), invoice.currency);

      const existing = await tx.payment.findFirst({
        where: { merchantId: input.merchantId, invoiceId: invoice.id, gateway: "STRIPE", status: "PENDING" },
        orderBy: { createdAt: "desc" },
        include: paymentTx,
      });
      if (existing) {
        const sameAmount = existing.amount.eq(balance);
        const sameCurrency = existing.currency.trim().toUpperCase() === invoice.currency.trim().toUpperCase();
        if (sameAmount && sameCurrency) return { payment: existing, keyOwned: false };

        // A partial payment changed the balance while this attempt was pending.
        // Retire it so a Checkout Session for the old amount is never handed out again.
        const retired = await tx.payment.updateMany({
          where: { id: existing.id, merchantId: input.merchantId, status: "PENDING" },
          data: { status: "FAILED", failureReason: "INVOICE_BALANCE_CHANGED" },
        });
        if (retired.count === 1) {
          await logActivity(tx, {
            merchantId: input.merchantId,
            action: "payment.superseded",
            entityType: "Payment",
            entityId: existing.id,
            before: { status: "PENDING", amount: existing.amount.toFixed(2) },
            after: { status: "FAILED", reason: "INVOICE_BALANCE_CHANGED", amount: balance.toFixed(2) },
          });
        }
      }

      const payment = await tx.payment.create({
        data: {
          merchantId: input.merchantId,
          invoiceId: invoice.id,
          amount: balance,
          currency: invoice.currency,
          gateway: "STRIPE",
          status: "PENDING",
          idempotencyKey: input.idempotencyKey ?? null,
        },
        include: paymentTx,
      });
      await logActivity(tx, {
        merchantId: input.merchantId,
        action: "payment.create",
        entityType: "Payment",
        entityId: payment.id,
        after: {
          status: payment.status,
          gateway: payment.gateway,
          invoiceId: invoice.id,
          amount: balance.toFixed(2),
          currency: payment.currency,
        },
      });
      return { payment, keyOwned: Boolean(input.idempotencyKey) };
    }, PAYMENT_TX_OPTIONS);

  try {
    return await run();
  } catch (error) {
    if (!isUniqueError(error) || !input.idempotencyKey) throw error;
    const existing = await prisma.payment.findUnique({
      where: { merchantId_idempotencyKey: { merchantId: input.merchantId, idempotencyKey: input.idempotencyKey } },
      include: paymentTx,
    });
    if (!existing) throw error;
    if (existing.gateway !== "STRIPE" || existing.invoiceId !== input.invoiceId) {
      throw new AppError(409, "Idempotency-Key was already used for another payment", "IDEMPOTENCY_KEY_CONFLICT");
    }
    return { payment: existing, keyOwned: true };
  }
}

async function attachSession(paymentId: string, merchantId: string, sessionId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const changed = await tx.payment.updateMany({
      where: {
        id: paymentId,
        merchantId,
        gateway: "STRIPE",
        status: "PENDING",
        OR: [{ gatewaySessionId: null }, { gatewaySessionId: sessionId }],
      },
      data: { gatewaySessionId: sessionId },
    });
    if (changed.count === 1) {
      await logActivity(tx, {
        merchantId,
        action: "payment.session_attached",
        entityType: "Payment",
        entityId: paymentId,
        after: { gatewaySessionId: sessionId },
      });
    }
  }, PAYMENT_TX_OPTIONS);
}

async function markExpired(payment: PaymentWithInvoice): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const changed = await tx.payment.updateMany({
      where: {
        id: payment.id,
        merchantId: payment.merchantId,
        status: "PENDING",
        gatewaySessionId: payment.gatewaySessionId,
      },
      data: { status: "FAILED", failureReason: "CHECKOUT_SESSION_EXPIRED" },
    });
    if (changed.count === 1) {
      await logActivity(tx, {
        merchantId: payment.merchantId,
        action: "payment.expired",
        entityType: "Payment",
        entityId: payment.id,
        before: { status: "PENDING" },
        after: { status: "FAILED", reason: "CHECKOUT_SESSION_EXPIRED" },
      });
    }
    return changed.count === 1;
  }, PAYMENT_TX_OPTIONS);
}

/** Ensures an existing PENDING attempt still matches the invoice before returning/giving it a session. */
async function assertPaymentStillApplies(payment: PaymentWithInvoice): Promise<void> {
  const invoice = await prisma.invoice.findFirst({
    where: { id: payment.invoiceId, merchantId: payment.merchantId },
  });
  if (!invoice) throw new AppError(404, "Invoice not found", "INVOICE_NOT_FOUND");
  assertInvoicePayable(invoice);
  if (
    !payableBalance(invoice).eq(payment.amount) ||
    invoice.currency.trim().toUpperCase() !== payment.currency.trim().toUpperCase()
  ) {
    throw new AppError(
      409,
      "Invoice balance has changed. Request a new payment link.",
      "INVOICE_BALANCE_CHANGED",
    );
  }
}

async function createSession(
  gateway: PaymentGatewayAdapter,
  payment: PaymentWithInvoice,
): Promise<{ redirectUrl: string; sessionId: string }> {
  let created;
  try {
    created = await gateway.createPaymentSession({
      paymentId: payment.id,
      invoiceId: payment.invoiceId,
      merchantId: payment.merchantId,
      invoiceNumber: payment.invoice.number,
      amount: payment.amount.toFixed(2),
      currency: payment.currency,
      customerEmail: payment.invoice.billToEmail,
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw gatewayUnavailable();
  }
  await attachSession(payment.id, payment.merchantId, created.sessionId);
  const current = await prisma.payment.findFirst({
    where: { id: payment.id, merchantId: payment.merchantId },
    select: { status: true },
  });
  if (!current || current.status !== "PENDING") {
    throw new AppError(409, "Payment is already being finalized", "PAYMENT_PROCESSING");
  }
  return created;
}

async function createPayLink(input: CreatePayLinkInput): Promise<PayLinkResult> {
  const gateway = getStripeGateway();
  let reservation = await reserveAttempt(input);

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const payment = reservation.payment;

    if (payment.status === "SUCCEEDED") {
      throw new AppError(409, "Payment has already completed", "PAYMENT_ALREADY_COMPLETED");
    }
    if (payment.status === "REFUNDED") {
      throw new AppError(409, "Payment has been refunded", "PAYMENT_ALREADY_COMPLETED");
    }
    if (payment.status === "FAILED") {
      throw new AppError(409, "This payment attempt is no longer active. Use a new Idempotency-Key.", "CHECKOUT_SESSION_EXPIRED");
    }

    await assertPaymentStillApplies(payment);

    if (payment.gatewaySessionId) {
      let session;
      try {
        session = await gateway.retrievePaymentSession(payment.gatewaySessionId);
      } catch (error) {
        if (error instanceof AppError) throw error;
        throw gatewayUnavailable();
      }
      assertSessionMatchesPayment(payment, session);

      if (session.paymentStatus === "paid") {
        throw new AppError(409, "Payment is already being finalized", "PAYMENT_PROCESSING");
      }
      if (session.status === "open" && session.url) {
        return {
          payment: { id: payment.id, status: payment.status },
          checkout: { redirectUrl: session.url, sessionId: payment.gatewaySessionId },
        };
      }
      if (session.status === "expired") {
        const expired = await markExpired(payment);
        if (!expired) {
          throw new AppError(409, "Payment is already being finalized", "PAYMENT_PROCESSING");
        }
        if (reservation.keyOwned) {
          throw new AppError(409, "Checkout session has expired. Use a new Idempotency-Key.", "CHECKOUT_SESSION_EXPIRED");
        }
        reservation = await reserveAttempt(input);
        continue;
      }
      throw new AppError(409, "Payment is already being finalized", "PAYMENT_PROCESSING");
    }

    const checkout = await createSession(gateway, payment);
    return {
      payment: { id: payment.id, status: payment.status },
      checkout,
    };
  }

  throw new AppError(409, "Could not create a new Checkout Session", "CHECKOUT_SESSION_UNAVAILABLE");
}

function toPaymentDto(payment: PaymentWithInvoice) {
  return {
    id: payment.id,
    invoiceId: payment.invoiceId,
    invoice: { id: payment.invoice.id, number: payment.invoice.number, status: payment.invoice.status },
    amount: payment.amount.toFixed(2),
    currency: payment.currency.trim(),
    method: payment.method,
    gateway: payment.gateway,
    status: payment.status,
    gatewayTxnId: payment.gatewayTxnId,
    gatewaySessionId: payment.gatewaySessionId,
    reference: payment.reference,
    note: payment.note,
    failureReason: payment.failureReason,
    paidAt: payment.paidAt,
    createdAt: payment.createdAt,
    updatedAt: payment.updatedAt,
  };
}

function localDayStartUtc(day: string, timeZone: string): Date {
  const [year, month, date] = day.split("-").map(Number);
  return zonedTimeToUtc({ year, month, day: date, hour: 0, minute: 0, second: 0, millisecond: 0 }, timeZone);
}

function localDayEndUtc(day: string, timeZone: string): Date {
  const [year, month, date] = day.split("-").map(Number);
  return zonedTimeToUtc({ year, month, day: date, hour: 23, minute: 59, second: 59, millisecond: 999 }, timeZone);
}

async function listPayments(merchantId: string, query: PaymentListQuery) {
  const pagination = paginationHelper.getPagination(query);
  const where: Prisma.PaymentWhereInput = { merchantId };

  if (query.status) where.status = query.status;
  if (query.gateway) where.gateway = query.gateway;
  if (query.method) where.method = query.method;
  if (query.invoiceId) where.invoiceId = query.invoiceId;
  if (query.search) {
    const contains = { contains: query.search, mode: "insensitive" as const };
    where.OR = [
      { reference: contains },
      { gatewayTxnId: contains },
      { gatewaySessionId: contains },
      { invoice: { is: { number: contains } } },
    ];
  }
  if (query.from || query.to) {
    if (query.from && query.to && query.from > query.to) {
      throw new AppError(400, "from must not be after to", "INVALID_DATE_RANGE");
    }
    const merchant = await prisma.merchant.findUnique({ where: { id: merchantId }, select: { timezone: true } });
    if (!merchant) throw new AppError(404, "Merchant not found", "MERCHANT_NOT_FOUND");
    where.createdAt = {
      ...(query.from ? { gte: localDayStartUtc(query.from, merchant.timezone) } : {}),
      ...(query.to ? { lte: localDayEndUtc(query.to, merchant.timezone) } : {}),
    };
  }

  const [rows, total] = await prisma.$transaction([
    prisma.payment.findMany({
      where,
      include: paymentTx,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: pagination.skip,
      take: pagination.take,
    }),
    prisma.payment.count({ where }),
  ]);

  return { rows: rows.map(toPaymentDto), meta: paginationHelper.getMeta(pagination, total) };
}

function parsePaidAt(paidAt: string | undefined, timeZone: string, fallback: Date): Date {
  if (!paidAt) return fallback;
  if (/^\d{4}-\d{2}-\d{2}$/.test(paidAt)) {
    const [year, month, date] = paidAt.split("-").map(Number);
    return zonedTimeToUtc({ year, month, day: date, hour: 12, minute: 0, second: 0, millisecond: 0 }, timeZone);
  }
  return new Date(paidAt);
}

function formatManualPaymentResult(
  payment: Payment,
  invoice: Invoice,
  subscription: Pick<Subscription, "id" | "status"> | null,
): RecordManualPaymentResult {
  return {
    payment: {
      id: payment.id,
      amount: payment.amount.toFixed(2),
      currency: payment.currency.trim(),
      method: payment.method,
      gateway: payment.gateway,
      status: payment.status,
      reference: payment.reference,
      note: payment.note,
      paidAt: payment.paidAt,
    },
    invoice: {
      id: invoice.id,
      number: invoice.number,
      status: invoice.status,
      amountPaid: invoice.amountPaid.toFixed(2),
      amountDue: (invoice.status === "VOID" ? new Prisma.Decimal(0) : payableBalance(invoice)).toFixed(2),
      total: invoice.total.toFixed(2),
    },
    subscription: subscription ? { id: subscription.id, status: subscription.status } : null,
  };
}

const escapeReceiptHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });

async function recordManualPayment(
  input: RecordManualPaymentInput,
): Promise<{ replayed: boolean; result: RecordManualPaymentResult }> {
  const merchant = await prisma.merchant.findFirst({
    where: { id: input.merchantId, deletedAt: null, isActive: true },
    select: { id: true, timezone: true },
  });
  if (!merchant) throw new AppError(404, "Merchant not found", "MERCHANT_NOT_FOUND");

  const loadReplay = async (tx: Prisma.TransactionClient = prisma) => {
    if (!input.idempotencyKey) return null;
    const existing = await tx.payment.findUnique({
      where: {
        merchantId_idempotencyKey: {
          merchantId: input.merchantId,
          idempotencyKey: input.idempotencyKey,
        },
      },
      include: {
        invoice: {
          include: {
            subscription: { select: { id: true, status: true } },
          },
        },
      },
    });
    if (!existing) return null;
    if (existing.gateway !== "MANUAL" || existing.invoiceId !== input.invoiceId) {
      throw new AppError(409, "Idempotency-Key was already used for another payment", "IDEMPOTENCY_KEY_CONFLICT");
    }
    return formatManualPaymentResult(existing, existing.invoice, existing.invoice.subscription);
  };

  let receiptContext: {
    billToEmail: string;
    billToName: string;
    invoiceNumber: string;
    paymentId: string;
    amountText: string;
  } | null = null;

  try {
    const outcome = await prisma.$transaction(async (tx) => {
      const replay = await loadReplay(tx);
      if (replay) {
        return { replayed: true, result: replay };
      }

      const invoice = await lockInvoiceForPayment(tx, input.merchantId, input.invoiceId);
      if (!invoice) throw new AppError(404, "Invoice not found", "INVOICE_NOT_FOUND");

      assertInvoicePayable(invoice);
      const amount = new Prisma.Decimal(input.amount);
      validateSettlementAmount(invoice, amount);

      const now = await getNow(input.merchantId, tx);
      const paidAtDate = parsePaidAt(input.paidAt, merchant.timezone, now);

      const payment = await tx.payment.create({
        data: {
          merchantId: input.merchantId,
          invoiceId: invoice.id,
          amount,
          currency: invoice.currency,
          method: input.method,
          gateway: "MANUAL",
          status: "SUCCEEDED",
          idempotencyKey: input.idempotencyKey ?? null,
          reference: input.reference?.trim() || null,
          note: input.note?.trim() || null,
          recordedById: input.actorUserId,
          paidAt: paidAtDate,
        },
      });

      const updatedInvoice = await applyPaymentToInvoice(tx, invoice, amount, paidAtDate);
      const activation = await activateSubscriptionAfterFullPayment(tx, updatedInvoice, payment.id, now);
      const subscription =
        activation?.subscription ??
        (await tx.subscription.findFirst({
          where: { id: updatedInvoice.subscriptionId, merchantId: input.merchantId },
          select: { id: true, status: true },
        }));

      await logActivity(tx, {
        merchantId: input.merchantId,
        actorUserId: input.actorUserId,
        action: "payment.record_manual",
        entityType: "Payment",
        entityId: payment.id,
        after: {
          paymentId: payment.id,
          invoiceId: updatedInvoice.id,
          amount: amount.toFixed(2),
          currency: updatedInvoice.currency.trim(),
          method: input.method,
          reference: payment.reference,
          invoiceStatus: updatedInvoice.status,
        },
      });

      receiptContext = {
        billToEmail: updatedInvoice.billToEmail,
        billToName: updatedInvoice.billToName,
        invoiceNumber: updatedInvoice.number,
        paymentId: payment.id,
        amountText: `${payment.currency.trim()} ${payment.amount.toFixed(2)}`,
      };

      return {
        replayed: false,
        result: formatManualPaymentResult(payment, updatedInvoice, subscription),
      };
    }, PAYMENT_TX_OPTIONS);

    if (!outcome.replayed && receiptContext) {
      const ctx: {
        billToEmail: string;
        billToName: string;
        invoiceNumber: string;
        paymentId: string;
        amountText: string;
      } = receiptContext;
      const subject = `Payment receipt for invoice ${ctx.invoiceNumber}`;
      const text =
        `Hello ${ctx.billToName},\n\n` +
        `We received your payment of ${ctx.amountText} for invoice ${ctx.invoiceNumber}.\n` +
        `Payment reference: ${ctx.paymentId}\n\nThank you.`;
      const html =
        `<p>Hello ${escapeReceiptHtml(ctx.billToName)},</p>` +
        `<p>We received your payment of <strong>${escapeReceiptHtml(ctx.amountText)}</strong> for invoice ` +
        `<strong>${escapeReceiptHtml(ctx.invoiceNumber)}</strong>.</p>` +
        `<p>Payment reference: ${escapeReceiptHtml(ctx.paymentId)}</p>`;

      await NotificationService.sendEmail({
        merchantId: input.merchantId,
        type: "PAYMENT_RECEIPT",
        recipient: ctx.billToEmail,
        relatedEntityType: "Payment",
        relatedEntityId: ctx.paymentId,
        rethrowOnError: false,
        mail: { subject, text, html },
      });
    }

    return outcome;
  } catch (error) {
    if (isUniqueError(error) && input.idempotencyKey) {
      const replay = await loadReplay();
      if (replay) return { replayed: true, result: replay };
    }
    throw error;
  }
}

/**
 * Server-verified Stripe Checkout Session reconciliation.
 * Retrieves the session directly from Stripe using the server's secret key (never trusting
 * client parameters) and runs the idempotent settlement transaction when paid.
 */
async function reconcileStripeSession(sessionId: string): Promise<{
  settled: boolean;
  sessionStatus: string | null;
  paymentStatus: string;
  payment: Payment | null;
  invoiceId: string | null;
  merchantId: string | null;
}> {
  const gateway = getStripeGateway();
  let session;
  try {
    session = await gateway.retrievePaymentSession(sessionId);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(404, "Checkout session not found", "SESSION_NOT_FOUND");
  }

  let existing = await prisma.payment.findFirst({
    where: { gateway: "STRIPE", gatewaySessionId: session.id },
    include: paymentTx,
  });
  if (!existing && session.metadata.paymentId) {
    existing = await prisma.payment.findFirst({
      where: { id: session.metadata.paymentId, gateway: "STRIPE" },
      include: paymentTx,
    });
  }

  if (!existing) {
    return {
      settled: false,
      sessionStatus: session.status,
      paymentStatus: session.paymentStatus,
      payment: null,
      invoiceId: null,
      merchantId: null,
    };
  }

  if (existing.status === "SUCCEEDED") {
    return {
      settled: true,
      sessionStatus: session.status,
      paymentStatus: session.paymentStatus,
      payment: existing,
      invoiceId: existing.invoiceId,
      merchantId: existing.merchantId,
    };
  }

  if (session.paymentStatus === "paid") {
    const syntheticEvent: VerifiedWebhookEvent = {
      eventId: `reconcile:${session.id}`,
      eventType: "checkout.session.completed",
      eventCreated: new Date(),
      livemode: false,
      payload: { source: "verify_session", sessionId: session.id },
      session,
    };

    const outcome = await prisma.$transaction(
      async (tx) => settleVerifiedStripeEvent(tx, syntheticEvent),
      PAYMENT_TX_OPTIONS,
    );

    if (outcome.receipt) {
      await deliverPaymentReceipt(outcome.receipt);
    }

    const refreshed = await prisma.payment.findFirst({
      where: { id: existing.id, merchantId: existing.merchantId },
    });

    return {
      settled: outcome.error === null && refreshed?.status === "SUCCEEDED",
      sessionStatus: session.status,
      paymentStatus: session.paymentStatus,
      payment: refreshed ?? existing,
      invoiceId: existing.invoiceId,
      merchantId: existing.merchantId,
    };
  }

  if (session.status === "expired" && existing.status === "PENDING") {
    await markExpired(existing);
    const refreshed = await prisma.payment.findFirst({
      where: { id: existing.id, merchantId: existing.merchantId },
    });
    return {
      settled: false,
      sessionStatus: session.status,
      paymentStatus: session.paymentStatus,
      payment: refreshed ?? existing,
      invoiceId: existing.invoiceId,
      merchantId: existing.merchantId,
    };
  }

  return {
    settled: false,
    sessionStatus: session.status,
    paymentStatus: session.paymentStatus,
    payment: existing,
    invoiceId: existing.invoiceId,
    merchantId: existing.merchantId,
  };
}

export const PaymentService = {
  createPayLink,
  listPayments,
  recordManualPayment,
  reconcileStripeSession,
  toPaymentDto,
};

export type { Invoice, Payment, PaymentStatus };
