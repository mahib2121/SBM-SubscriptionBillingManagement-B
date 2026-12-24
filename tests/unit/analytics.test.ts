import { describe, expect, it } from 'vitest'
import { AnalyticsService } from '../../src/app/module/analytics/analytics.service'
import { money } from '../../src/app/utils/money'

const { monthlyAmount, monthRanges, statusAt, percent } = AnalyticsService

describe('monthlyAmount', () => {
    it('normalises every interval to a month', () => {
        expect(money.format(monthlyAmount('2500', 'MONTH', 1))).toBe('2500.00')
        expect(money.format(monthlyAmount('3000', 'MONTH', 3))).toBe('1000.00')
        expect(money.format(monthlyAmount('12000', 'YEAR', 1))).toBe('1000.00')
        expect(money.format(monthlyAmount('100', 'WEEK', 1))).toBe('433.33')
        expect(money.format(monthlyAmount('10', 'DAY', 1))).toBe('304.17')
    })

    it('is not rounded until the total is', () => {
        // Three 100/3 shares add up to exactly 100.00.
        const third = monthlyAmount('100', 'MONTH', 3)
        expect(money.format(third.add(third).add(third))).toBe('100.00')
    })
})

describe('monthRanges', () => {
    it('returns calendar months in the merchant timezone, oldest first', () => {
        const ranges = monthRanges(new Date('2026-12-23T10:00:00Z'), 'Asia/Dhaka', 3)
        expect(ranges.map(r => r.month)).toEqual(['2026-10', '2026-11', '2026-12'])
        // Midnight 1 Dec in Dhaka (UTC+6) is 18:00 on 30 Nov UTC.
        expect(ranges[2].start.toISOString()).toBe('2026-11-30T18:00:00.000Z')
        expect(ranges[2].end.toISOString()).toBe('2026-12-31T18:00:00.000Z')
        expect(ranges[1].end).toEqual(ranges[2].start)
    })

    it('crosses the year boundary', () => {
        const ranges = monthRanges(new Date('2027-01-05T00:00:00Z'), 'Asia/Dhaka', 2)
        expect(ranges.map(r => r.month)).toEqual(['2026-12', '2027-01'])
    })

    it('uses the local date, not the UTC date', () => {
        // 19:00 UTC on 30 Nov is already 1 Dec in Dhaka.
        const [range] = monthRanges(new Date('2026-11-30T19:00:00Z'), 'Asia/Dhaka', 1)
        expect(range.month).toBe('2026-12')
    })
})

describe('statusAt', () => {
    const events = [
        { type: 'CREATED' as const, fromStatus: null, toStatus: 'TRIALING' as const, occurredAt: new Date('2026-10-01T00:00:00Z') },
        { type: 'ACTIVATED' as const, fromStatus: 'TRIALING' as const, toStatus: 'ACTIVE' as const, occurredAt: new Date('2026-10-15T00:00:00Z') },
        { type: 'CANCELED' as const, fromStatus: 'ACTIVE' as const, toStatus: 'CANCELED' as const, occurredAt: new Date('2026-12-02T00:00:00Z') },
    ]

    it('returns the status after the last event at or before the instant', () => {
        expect(statusAt(events, new Date('2026-09-30T00:00:00Z'))).toBeNull()
        expect(statusAt(events, new Date('2026-10-01T00:00:00Z'))).toBe('TRIALING')
        expect(statusAt(events, new Date('2026-11-30T00:00:00Z'))).toBe('ACTIVE')
        expect(statusAt(events, new Date('2026-12-10T00:00:00Z'))).toBe('CANCELED')
    })
})

describe('percent', () => {
    it('formats with two decimals and is null without a base', () => {
        expect(percent(1, 3)).toBe('33.33')
        expect(percent(2, 3)).toBe('66.67')
        expect(percent(0, 10)).toBe('0.00')
        expect(percent(1, 0)).toBeNull()
    })
})
