import { describe, expect, it } from 'vitest'
import { PlanValidation } from '../../src/app/module/plan/plan.validation'
import { ProductValidation } from '../../src/app/module/product/product.validation'

const base = { productId: 'prd_1', name: 'Pro Monthly', amount: 2500 }

describe('PlanValidation.create', () => {
    it('accepts a number or string amount and keeps it as a string', () => {
        expect(PlanValidation.create.parse(base).amount).toBe('2500')
        expect(PlanValidation.create.parse({ ...base, amount: '2500.50' }).amount).toBe('2500.50')
    })

    it('fills defaults', () => {
        expect(PlanValidation.create.parse(base)).toMatchObject({ interval: 'MONTH', intervalCount: 1, trialDays: 0, setupFee: '0' })
    })

    it('uppercases the currency', () => {
        expect(PlanValidation.create.parse({ ...base, currency: 'bdt' }).currency).toBe('BDT')
        expect(PlanValidation.create.safeParse({ ...base, currency: 'BDTX' }).success).toBe(false)
    })

    it('rejects zero, negative and over-precise amounts', () => {
        for (const amount of [0, '0.00', -1, '12.345', 'abc', '1e5']) {
            expect(PlanValidation.create.safeParse({ ...base, amount }).success, String(amount)).toBe(false)
        }
    })

    it('allows a zero setup fee but not a negative one', () => {
        expect(PlanValidation.create.safeParse({ ...base, setupFee: 0 }).success).toBe(true)
        expect(PlanValidation.create.safeParse({ ...base, setupFee: -5 }).success).toBe(false)
    })

    it('checks interval, intervalCount and trialDays', () => {
        expect(PlanValidation.create.safeParse({ ...base, interval: 'QUARTER' }).success).toBe(false)
        expect(PlanValidation.create.safeParse({ ...base, intervalCount: 0 }).success).toBe(false)
        expect(PlanValidation.create.safeParse({ ...base, trialDays: 366 }).success).toBe(false)
    })
})

describe('PlanValidation.update', () => {
    it('rejects fields that cannot change', () => {
        for (const extra of [{ productId: 'x' }, { currency: 'USD' }, { interval: 'YEAR' }, { intervalCount: 3 }]) {
            expect(PlanValidation.update.safeParse({ name: 'x', ...extra }).success, JSON.stringify(extra)).toBe(false)
        }
    })

    it('requires at least one field', () => {
        expect(PlanValidation.update.safeParse({}).success).toBe(false)
        expect(PlanValidation.update.parse({ amount: '3000' })).toEqual({ amount: '3000' })
    })
})

describe('ProductValidation', () => {
    it('trims the name and rejects empty updates and unknown keys', () => {
        expect(ProductValidation.create.parse({ name: '  Accounting  ' }).name).toBe('Accounting')
        expect(ProductValidation.update.safeParse({}).success).toBe(false)
        expect(ProductValidation.update.safeParse({ isActive: true }).success).toBe(false)
    })
})
