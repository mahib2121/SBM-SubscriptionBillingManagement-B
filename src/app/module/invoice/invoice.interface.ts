import type { Prisma, PrismaClient } from "@prisma/client";
import type { Transporter } from "nodemailer";
import type { z } from "zod";
import type { InvoiceValidations } from "./invoice.validation";

export type Tx = Prisma.TransactionClient;
export type Money = Prisma.Decimal;

export type InvoiceWithLines = Prisma.InvoiceGetPayload<{ include: { lineItems: true } }>;

export interface LineInput {
  description: string;
  quantity: number;
  unitAmount: string | number | Money;
}

export interface CreateInvoiceInput {
  merchantId: string;
  subscriptionId: string;
  currency: string;
  periodStart: Date;
  periodEnd: Date;
  lines: LineInput[];
  now: Date; // real time or SystemClock time, decided by the billing engine
  dueInDays?: number;
}

export type ListQuery = z.infer<typeof InvoiceValidations.listQuery>;

export interface Party {
  name: string;
  email?: string;
  company?: string | null;
  billingAddress?: string | null;
  vatNumber?: string | null;
  timezone?: string;
}

/** Implemented by the Payments module (SSLCommerz). */
export type CreatePaymentSession = (invoice: InvoiceWithLines) => Promise<{ redirectUrl: string; sessionId: string }>;

export interface InvoiceDeps {
  db: PrismaClient;
  mailer: Transporter;
  createPaymentSession?: CreatePaymentSession;
}
