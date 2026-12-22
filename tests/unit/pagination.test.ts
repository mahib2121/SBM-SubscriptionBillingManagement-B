import { describe, expect, it } from 'vitest'
import { paginationHelper } from '../../src/app/utils/pagination'

describe('pagination', () => {
    it('uses page 1 and limit 20 by default', () => {
        expect(paginationHelper.getPagination()).toEqual({ page: 1, limit: 20, skip: 0, take: 20 })
    })

    it('computes skip from page and limit, including string input from the query', () => {
        expect(paginationHelper.getPagination({ page: '3', limit: '10' })).toEqual({ page: 3, limit: 10, skip: 20, take: 10 })
    })

    it('caps limit at 100 and ignores invalid values', () => {
        expect(paginationHelper.getPagination({ limit: 500 }).limit).toBe(100)
        expect(paginationHelper.getPagination({ page: 0, limit: -5 })).toEqual({ page: 1, limit: 20, skip: 0, take: 20 })
        expect(paginationHelper.getPagination({ page: 'abc', limit: '2.5' })).toEqual({ page: 1, limit: 20, skip: 0, take: 20 })
    })

    it('builds meta', () => {
        expect(paginationHelper.getMeta({ page: 2, limit: 20 }, 41)).toEqual({ page: 2, limit: 20, total: 41, totalPages: 3 })
        expect(paginationHelper.getMeta({ page: 1, limit: 20 }, 0)).toEqual({ page: 1, limit: 20, total: 0, totalPages: 0 })
    })
})
