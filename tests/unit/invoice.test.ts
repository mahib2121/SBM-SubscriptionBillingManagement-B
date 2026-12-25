import { describe, expect, it } from 'vitest'
import { InvoiceService } from '../../src/app/module/invoice/invoice.service'
import { InvoiceValidation } from '../../src/app/module/invoice/invoice.validation'
import { money } from '../../src/app/utils/money'

const { calculateTotals, assertPayable } = InvoiceService

describe('calculateTotals', () => {
    it('matches the spec example: 2500 + 15% VAT = 2875', () => {
        const t = calculateTotals([{ description: 'Pro Monthly', quantity: 1, unitAmount: '2500' }], 15)
        expect(money.format(t.subtotal)).toBe('2500.00')
        expect(money.format(t.vatAmount)).toBe('375.00')
        expect(money.format(t.total)).toBe('2875.00')
    })

    it('multiplies quantity, keeps line order and rounds VAT half up on the subtotal', () => {
        const t = calculateTotals(
            [
                { description: 'Seat', quantity: 3, unitAmount: '0.10' },
                { description: 'Setup', quantity: 1, unitAmount: '0.01' },
            ],
            '15',
        )
        expect(t.items.map(i => [i.sortOrder, money.format(i.amount)])).toEqual([[0, '0.30'], [1, '0.01']])
        expect(money.format(t.subtotal)).toBe('0.31')
        expect(money.format(t.vatAmount)).toBe('0.05') // 0.0465 -> 0.05
        expect(money.format(t.total)).toBe('0.36')
    })

    it('gives zero VAT when the rate is 0', () => {
        const t = calculateTotals([{ description: 'Plan', quantity: 1, unitAmount: '999.99' }], 0)
        expect(money.format(t.vatAmount)).toBe('0.00')
        expect(money.format(t.total)).toBe('999.99')
    })
})

describe('assertPayable', () => {
    it('allows OPEN, PARTIALLY_PAID and OVERDUE', () => {
        for (const status of ['OPEN', 'PARTIALLY_PAID', 'OVERDUE']) expect(() => assertPayable({ status })).not.toThrow()
    })

    it('rejects PAID, VOID and DRAFT with 409', () => {
        for (const status of ['PAID', 'VOID', 'DRAFT']) {
            expect(() => assertPayable({ status })).toThrow(expect.objectContaining({ statusCode: 409, code: 'INVOICE_NOT_PAYABLE' }))
        }
    })
})

describe('InvoiceValidation', () => {
    it('accepts a valid list query and coerces page and limit', () => {
        expect(InvoiceValidation.list.parse({ page: '2', limit: '50', status: 'OVERDUE', from: '2027-01-01', to: '2027-01-31' }))
            .toMatchObject({ page: 2, limit: 50, status: 'OVERDUE' })
    })

    it('rejects a limit over 100, an unknown status, a bad date and from after to', () => {
        expect(InvoiceValidation.list.safeParse({ limit: '101' }).success).toBe(false)
        expect(InvoiceValidation.list.safeParse({ status: 'UNPAID' }).success).toBe(false)
        expect(InvoiceValidation.list.safeParse({ from: '2027-02-30' }).success).toBe(false)
        expect(InvoiceValidation.list.safeParse({ from: '2027-02-01', to: '2027-01-01' }).success).toBe(false)
    })

    it('requires a void reason and rejects extra keys', () => {
        expect(InvoiceValidation.void.safeParse({}).success).toBe(false)
        expect(InvoiceValidation.void.safeParse({ reason: 'ok' }).success).toBe(false)
        expect(InvoiceValidation.void.safeParse({ reason: 'Duplicate', status: 'PAID' }).success).toBe(false)
        expect(InvoiceValidation.void.parse({ reason: '  Duplicate  ' }).reason).toBe('Duplicate')
    })
})
