import { AppError } from "../../errors/AppError";
import { prisma } from "../../lib/prisma";
import { PaymentService } from "../payment/payment.service";
import type { ICheckoutResult, IPublicInvoice } from "./pay.interface";

const PAYABLE = ["OPEN", "PARTIALLY_PAID", "OVERDUE"] as const;

// One generic 404 for every unknown token, so the page reveals nothing about other invoices or merchants.
const notFound = () => new AppError(404, "Payment link not found", "PAY_LINK_NOT_FOUND");

async function findByToken(payToken: string) {
  const invoice = await prisma.invoice.findUnique({
    where: { payToken },
    include: {
      merchant: { select: { name: true, logoUrl: true } },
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
  const canPay = (PAYABLE as readonly string[]).includes(inv.status) && amountDue.gt(0);

  return {
    merchant: { name: inv.merchant.name, logoUrl: inv.merchant.logoUrl },
    invoiceNumber: inv.number,
    status: inv.status,
    currency: inv.currency,
    billToName: inv.billToName,
    periodStart: inv.periodStart,
    periodEnd: inv.periodEnd,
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
    amountDue: amountDue.toFixed(2),
    dueDate: inv.dueDate,
    canPay,
  };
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

export const PayService = { getPayPage, startCheckout };
