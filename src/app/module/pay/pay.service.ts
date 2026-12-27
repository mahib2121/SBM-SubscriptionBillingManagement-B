import { AppError } from "../../errors/AppError";
import { prisma } from "../../lib/prisma";
import { isOnlineGatewayConfigured } from "../gateway/gateway.service";
import { InvoiceService } from "../invoice/invoice.service";
import { PaymentService } from "../payment/payment.service";
import type { ICheckoutResult, IPublicInvoice } from "./pay.interface";

const PAYABLE = ["OPEN", "PARTIALLY_PAID", "OVERDUE"] as const;

// One generic 404 for every unknown token, so the page reveals nothing about other invoices or merchants.
const notFound = () => new AppError(404, "Payment link not found", "PAY_LINK_NOT_FOUND");

async function findByToken(payToken: string) {
  const invoice = await prisma.invoice.findUnique({
    where: { payToken },
    include: {
      merchant: { select: { name: true, logoUrl: true, email: true, timezone: true } },
      lineItems: { orderBy: { sortOrder: "asc" } },
    },
  });
  // A DRAFT invoice has not been issued yet, so treat it like an unknown link.
  if (!invoice || invoice.status === "DRAFT") throw notFound();
  return invoice;
}

/** GET /pay/:payToken — read-only view of one invoice. No amounts are calculated here. */
async function getPayPage(payToken: string): Promise<IPublicInvoice> {
  const inv = await findByToken(payToken);
  const amountDue = inv.total.minus(inv.amountPaid);
  const onlinePaymentEnabled = isOnlineGatewayConfigured();
  const payable = (PAYABLE as readonly string[]).includes(inv.status) && amountDue.gt(0);
  const canPay = payable && onlinePaymentEnabled;

  return {
    payToken: inv.payToken,
    merchant: {
      name: inv.merchant.name,
      logoUrl: inv.merchant.logoUrl,
      email: inv.merchant.email,
      timezone: inv.merchant.timezone,
    },
    number: inv.number,
    invoiceNumber: inv.number,
    status: inv.status,
    currency: inv.currency,
    billToName: inv.billToName,
    billToCompany: inv.billToCompany,
    periodStart: inv.periodStart,
    periodEnd: inv.periodEnd,
    issuedAt: inv.issuedAt,
    dueDate: inv.dueDate,
    paidAt: inv.paidAt,
    voidedAt: inv.voidedAt,
    lineItems: inv.lineItems.map((l) => ({
      description: l.description,
      quantity: l.quantity,
      unitAmount: l.unitAmount.toFixed(2),
      amount: l.amount.toFixed(2),
    })),
    subtotal: inv.subtotal.toFixed(2),
    vatRate: inv.vatRate.toFixed(2),
    vatAmount: inv.vatAmount.toFixed(2),
    total: inv.total.toFixed(2),
    amountPaid: inv.amountPaid.toFixed(2),
    amountDue: inv.status === "VOID" ? "0.00" : amountDue.toFixed(2),
    canPay,
    onlinePaymentEnabled,
  };
}

/** GET /pay/:payToken/pdf — public A4 PDF download using the unguessable payToken. */
async function getPayPdf(payToken: string) {
  const inv = await findByToken(payToken);
  return InvoiceService.getPdf(inv.merchantId, inv.id);
}

/** POST /pay/:payToken/checkout — starts gateway checkout. Takes NO amount from the browser. */
async function startCheckout(payToken: string): Promise<ICheckoutResult> {
  const inv = await findByToken(payToken);

  if (inv.status === "PAID" || inv.status === "VOID" || inv.total.minus(inv.amountPaid).lte(0)) {
    throw new AppError(409, "This invoice has nothing to pay", "NOTHING_TO_PAY");
  }

  // Reuse the logged-in pay-link logic: it locks the invoice, reads the balance from the
  // database, reuses an open checkout session and blocks duplicate payments.
  const result = await PaymentService.createPayLink({
    merchantId: inv.merchantId,
    invoiceId: inv.id,
  });

  return { redirectUrl: result.checkout.redirectUrl };
}

/**
 * POST /pay/verify-session — verifies a Stripe Checkout Session directly with Stripe,
 * settles the payment idempotently if paid, and returns the updated public invoice summary.
 */
async function verifyCheckoutSession(sessionId: string): Promise<IPublicInvoice> {
  const reconciled = await PaymentService.reconcileStripeSession(sessionId);
  if (!reconciled.invoiceId) {
    throw notFound();
  }

  const invoice = await prisma.invoice.findUnique({
    where: { id: reconciled.invoiceId },
    select: { payToken: true },
  });
  if (!invoice) throw notFound();

  const publicInvoice = await getPayPage(invoice.payToken);
  const p = reconciled.payment;

  return {
    ...publicInvoice,
    payment: p
      ? {
          id: p.id,
          status: p.status,
          amount: p.amount.toFixed(2),
          gatewayTxnId: p.gatewayTxnId,
          paidAt: p.paidAt,
        }
      : null,
  };
}

export const PayService = { getPayPage, getPayPdf, startCheckout, verifyCheckoutSession };
