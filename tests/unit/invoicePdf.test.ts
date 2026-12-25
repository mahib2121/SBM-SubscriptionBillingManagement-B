import { PDFDocument } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { Prisma } from '../../src/generated/prisma/client'
import { TInvoiceWithLines } from '../../src/app/module/invoice/invoice.interface'
import { invoicePdfFilename, invoicePdfPathname, renderInvoicePdf } from '../../src/app/module/invoice/invoice.pdf'

const D = (v: string) => new Prisma.Decimal(v)

const seller = {
    name: 'Acme Software Ltd',
    email: 'billing@acme.com.bd',
    phone: '01711000000',
    address: 'House 12, Road 5, Dhanmondi, Dhaka',
    vatNumber: 'BIN-000123456',
    timezone: 'Asia/Dhaka',
}

const makeInvoice = (overrides: Partial<TInvoiceWithLines> = {}): TInvoiceWithLines => ({
    id: 'inv_01',
    merchantId: 'mer_01',
    customerId: 'cus_01',
    subscriptionId: 'sub_01',
    number: 'ACME-2027-0001',
    status: 'OPEN',
    periodStart: new Date('2027-01-02T18:00:00.000Z'),
    periodEnd: new Date('2027-02-02T18:00:00.000Z'),
    currency: 'BDT',
    subtotal: D('2500'),
    vatRate: D('15'),
    vatAmount: D('375'),
    total: D('2875'),
    amountPaid: D('0'),
    billToName: 'Karim Traders',
    billToEmail: 'billing@karim.com.bd',
    billToCompany: 'Karim Traders Ltd',
    billToAddress: 'Agrabad, Chattogram',
    billToVatNumber: null,
    payToken: 'tok_01',
    pdfKey: null,
    dueDate: new Date('2027-01-09T18:00:00.000Z'),
    issuedAt: new Date('2027-01-02T18:00:00.000Z'),
    paidAt: null,
    voidedAt: null,
    voidReason: null,
    createdAt: new Date('2027-01-02T18:00:00.000Z'),
    updatedAt: new Date('2027-01-02T18:00:00.000Z'),
    lineItems: [
        {
            id: 'li_01',
            merchantId: 'mer_01',
            invoiceId: 'inv_01',
            description: 'Pro Monthly (3 Jan 2027 - 3 Feb 2027)',
            quantity: 1,
            unitAmount: D('2500'),
            amount: D('2500'),
            sortOrder: 0,
            createdAt: new Date('2027-01-02T18:00:00.000Z'),
        },
    ],
    ...overrides,
})

describe('renderInvoicePdf', () => {
    it('renders a one-page A4 PDF titled with the invoice number', async () => {
        const buffer = await renderInvoicePdf(makeInvoice(), seller)
        expect(buffer.subarray(0, 5).toString()).toBe('%PDF-')

        const doc = await PDFDocument.load(buffer)
        expect(doc.getPageCount()).toBe(1)
        expect(doc.getTitle()).toBe('Invoice ACME-2027-0001')
        const { width, height } = doc.getPage(0).getSize()
        expect([Math.round(width), Math.round(height)]).toEqual([595, 842])
    })

    it('does not fail on characters the font cannot draw, such as Bangla', async () => {
        const invoice = makeInvoice({ billToName: 'করিম ট্রেডার্স', billToAddress: 'আগ্রাবাদ, চট্টগ্রাম' })
        await expect(renderInvoicePdf(invoice, seller)).resolves.toBeInstanceOf(Buffer)
    })

    it('continues the line items on a new page when they do not fit', async () => {
        const base = makeInvoice().lineItems[0]
        const lineItems = Array.from({ length: 60 }, (_, i) => ({
            ...base,
            id: `li_${i}`,
            sortOrder: i,
            description: `Seat ${i + 1} with a long description that has to wrap onto a second line in the table`,
        }))
        const doc = await PDFDocument.load(await renderInvoicePdf(makeInvoice({ lineItems }), seller))
        expect(doc.getPageCount()).toBeGreaterThan(1)
    })

    it('renders a VOID invoice', async () => {
        const buffer = await renderInvoicePdf(makeInvoice({ status: 'VOID' }), seller)
        expect(buffer.subarray(0, 5).toString()).toBe('%PDF-')
    })
})

describe('invoice PDF names', () => {
    it('stores one file while issued and another once void, per merchant and invoice', () => {
        expect(invoicePdfPathname({ merchantId: 'mer_01', id: 'inv_01', status: 'OPEN' })).toBe('invoices/mer_01/inv_01/issued.pdf')
        expect(invoicePdfPathname({ merchantId: 'mer_01', id: 'inv_01', status: 'PAID' })).toBe('invoices/mer_01/inv_01/issued.pdf')
        expect(invoicePdfPathname({ merchantId: 'mer_01', id: 'inv_01', status: 'VOID' })).toBe('invoices/mer_01/inv_01/void.pdf')
    })

    it('makes a safe download name from the invoice number', () => {
        expect(invoicePdfFilename({ number: 'ACME-2027-0001' })).toBe('ACME-2027-0001.pdf')
        expect(invoicePdfFilename({ number: 'A/B 2027#1' })).toBe('A_B_2027_1.pdf')
    })
})
