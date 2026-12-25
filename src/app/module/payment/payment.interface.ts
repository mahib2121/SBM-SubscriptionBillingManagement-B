import type { Invoice, Payment, PaymentGateway, PaymentMethod, PaymentStatus } from "../../../generated/prisma/client";

export interface CreatePayLinkInput {
  merchantId: string;
  invoiceId: string;
  idempotencyKey?: string;
}

export interface PayLinkResult {
  payment: { id: string; status: PaymentStatus };
  checkout: { redirectUrl: string; sessionId: string };
}

export interface PaymentListQuery {
  page: number;
  limit: number;
  status?: PaymentStatus;
  gateway?: PaymentGateway;
  method?: PaymentMethod;
  invoiceId?: string;
  search?: string;
  from?: string;
  to?: string;
}

export type PaymentWithInvoice = Payment & {
  invoice: Invoice;
};

export interface PaymentReceiptJob {
  notificationId: string;
  merchantId: string;
  paymentId: string;
}
