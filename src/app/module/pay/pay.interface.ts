// Only the fields the public pay page may show. No internal ids, no other invoices.

export interface IPublicLineItem {
  description: string;
  quantity: number;
  unitAmount: string;
  amount: string;
}

export interface IPublicInvoice {
  merchant: { name: string; logoUrl: string | null };
  invoiceNumber: string;
  status: string;
  currency: string;
  billToName: string;
  periodStart: Date;
  periodEnd: Date;
  lineItems: IPublicLineItem[];
  subtotal: string;
  vatRate: string;
  vatAmount: string;
  total: string;
  amountPaid: string;
  amountDue: string;
  dueDate: Date;
  canPay: boolean; // false for PAID, VOID, DRAFT or nothing left to pay
}

export interface ICheckoutResult {
  redirectUrl: string;
}
