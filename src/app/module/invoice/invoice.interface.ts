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

/** The seller details printed at the top of the invoice PDF. */
export interface IInvoicePdfSeller {
  name: string
  email: string | null
  phone: string | null
  address: string | null
  vatNumber: string | null
  timezone: string
}

/** Statuses that can still receive a payment. */
export const PAYABLE_INVOICE_STATUSES = ['OPEN', 'PARTIALLY_PAID', 'OVERDUE'] as const
