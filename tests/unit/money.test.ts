import { describe, expect, it } from 'vitest'
import { Prisma } from '../../src/generated/prisma/client'
import { money } from '../../src/app/utils/money'

describe('money', () => {
    it('formats with exactly two decimals', () => {
        expect(money.format('2500')).toBe('2500.00')
        expect(money.format(new Prisma.Decimal('2875.5'))).toBe('2875.50')
        expect(money.format(0)).toBe('0.00')
    })

    it('rounds half up', () => {
        expect(money.format('2.005')).toBe('2.01')
        expect(money.format('2.004')).toBe('2.00')
        expect(money.format('-2.005')).toBe('-2.01')
    })

    it('computes VAT without floating point error', () => {
        // 0.1 + 0.2 style errors must not appear: 2500 x 15% = 375.00 exactly
        const vat = money.round(new Prisma.Decimal('2500').mul('15').div(100))
        expect(vat.toFixed(2)).toBe('375.00')
        expect(money.format(new Prisma.Decimal('0.1').add('0.2'))).toBe('0.30')
    })

    it('returns a Decimal from round', () => {
        expect(Prisma.Decimal.isDecimal(money.round('1.239'))).toBe(true)
        expect(money.round('1.235').toString()).toBe('1.24')
    })
})
