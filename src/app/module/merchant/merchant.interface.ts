// Types shared inside or outside the merchant module.

export type TMerchant = {
  id: string;
  name: string;
  slug: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  logoUrl: string | null;
  vatNumber: string | null;
  defaultCurrency: string;
  timezone: string;
  vatRate: string;
  invoicePrefix: string;
  nextInvoiceSeq: number;
  invoiceDueDays: number;
  isSandbox: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type TMerchantCreateInput = {
  name: string;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  logoUrl?: string | null;
  vatNumber?: string | null;
  defaultCurrency?: string;
  timezone?: string;
  vatRate?: string | number;
  invoicePrefix?: string;
  invoiceDueDays?: number;
};

export type TMerchantUpdateInput = {
  name?: string;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  logoUrl?: string | null;
  vatNumber?: string | null;
  defaultCurrency?: string;
  timezone?: string;
  vatRate?: string | number;
  invoicePrefix?: string;
  invoiceDueDays?: number;
};
