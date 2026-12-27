// Only the fields the public pay page may show. No internal ids, no other invoices.

export interface IPublicLineItem {
  description: string;
  quantity: number;
  unitAmount: string;
  amount: string;
}

export interface IPublicInvoice {
  payToken?: string;
  merchant: { name: string; logoUrl: string | null; email: string | null; timezone: string };
  number: string;
  invoiceNumber: string;
  status: string;
  currency: string;
  billToName: string;
  billToCompany: string | null;
  periodStart: Date;
  periodEnd: Date;
  issuedAt: Date | null;
  dueDate: Date;
  paidAt: Date | null;
  voidedAt: Date | null;
  lineItems: IPublicLineItem[];
  subtotal: string;
  vatRate: string;
  vatAmount: string;
  total: string;
  amountPaid: string;
  amountDue: string;
  canPay: boolean; // false for PAID, VOID, DRAFT, nothing left to pay, or online gateway disabled
  onlinePaymentEnabled: boolean;
  payment?: {
    id: string;
    status: string;
    amount: string;
    gatewayTxnId: string | null;
    paidAt: Date | null;
  } | null;
}

export interface ICheckoutResult {
  redirectUrl: string;
}
