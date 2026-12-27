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

export interface RecordManualPaymentInput {
  merchantId: string;
  actorUserId: string;
  invoiceId: string;
  amount: string | number;
  method: PaymentMethod;
  reference?: string | null;
  note?: string | null;
  paidAt?: string;
  idempotencyKey?: string;
}

export interface RecordManualPaymentResult {
  payment: {
    id: string;
    amount: string;
    currency: string;
    method: PaymentMethod | null;
    gateway: PaymentGateway;
    status: PaymentStatus;
    reference: string | null;
    note: string | null;
    paidAt: Date | null;
  };
  invoice: {
    id: string;
    number: string;
    status: Invoice["status"];
    amountPaid: string;
    amountDue: string;
    total: string;
  };
  subscription: {
    id: string;
    status: string;
  } | null;
}
