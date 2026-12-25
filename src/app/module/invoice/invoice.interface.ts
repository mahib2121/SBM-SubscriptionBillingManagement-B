// import type { Prisma, PrismaClient } from "@prisma/client";
// import type { Transporter } from "nodemailer";
// import type { z } from "zod";
// import type { InvoiceValidations } from "./invoice.validation";

// export type Tx = Prisma.TransactionClient;
// export type Money = Prisma.Decimal;

// export type InvoiceWithLines = Prisma.InvoiceGetPayload<{ include: { lineItems: true } }>;

// export interface LineInput {
//   description: string;
//   quantity: number;
//   unitAmount: string | number | Money;
// }

// export interface CreateInvoiceInput {
//   merchantId: string;
//   subscriptionId: string;
//   currency: string;
//   periodStart: Date;
//   periodEnd: Date;
//   lines: LineInput[];
//   now: Date; // real time or SystemClock time, decided by the billing engine
//   dueInDays?: number;
// }

// export type ListQuery = z.infer<typeof InvoiceValidations.listQuery>;

// export interface Party {
//   name: string;
//   email?: string;
//   company?: string | null;
//   billingAddress?: string | null;
//   vatNumber?: string | null;
//   timezone?: string;
// }

// /** Implemented by the Payments module (SSLCommerz). */
// export type CreatePaymentSession = (invoice: InvoiceWithLines) => Promise<{ redirectUrl: string; sessionId: string }>;

// export interface InvoiceDeps {
//   db: PrismaClient;
//   mailer: Transporter;
//   createPaymentSession?: CreatePaymentSession;
// }

// Types shared inside or outside the invoice module.
import { z } from 'zod'
import { Prisma } from '../../../generated/prisma/client'
import { TMoneyInput } from '../../utils/money'
import { InvoiceValidation } from './invoice.validation'

export type TInvoiceListQuery = z.infer<typeof InvoiceValidation.list>
export type TInvoiceVoidInput = z.infer<typeof InvoiceValidation.void>

export type TInvoiceWithLines = Prisma.InvoiceGetPayload<{ include: { lineItems: true } }>

export interface IInvoiceLineInput {
  description: string
  quantity: number
  unitAmount: TMoneyInput
}

/** What the billing engine passes to InvoiceService.createInvoice. */
export interface ICreateInvoiceInput {
  merchantId: string
  subscriptionId: string
  currency: string
  periodStart: Date
  periodEnd: Date
  lines: IInvoiceLineInput[]
  /** "Now" from the clock helper, read by the caller inside its transaction. */
  now: Date
  /** Overrides Merchant.invoiceDueDays. */
  dueInDays?: number
  /** Null when the worker creates the invoice. */
  actorUserId?: string | null
}

/** Statuses that can still receive a payment. */
export const PAYABLE_INVOICE_STATUSES = ['OPEN', 'PARTIALLY_PAID', 'OVERDUE'] as const
///////////////
invoice.route
import { Router } from "express";
import { auth } from "../../middleware/checkAuth";
import { checkTenant } from "../../middleware/checkTenant";
import { checkRole } from "../../middleware/checkRole";
import { validateRequest } from "../../middleware/validateRequest";
import { InvoiceController } from "./invoice.controller";
import { InvoiceValidation } from "./invoice.validation";

const router = Router();
router.use(auth(), checkTenant);
router.get(
  "/",
  validateRequest({ query: InvoiceValidation.list }),
  InvoiceController.list,
);
router.get(
  "/:id",
  validateRequest({ params: InvoiceValidation.id }),
  InvoiceController.get,
);
router.post(
  "/:id/send",
  checkRole("OWNER", "ADMIN"),
  validateRequest({ params: InvoiceValidation.id }),
  InvoiceController.send,
);
router.post(
  "/:id/void",
  checkRole("OWNER", "ADMIN"),
  validateRequest({ params: InvoiceValidation.id, body: InvoiceValidation.void }),
  InvoiceController.void,
);
export const InvoiceRoutes = router;