import { describe, expect, it, vi } from 'vitest'
import { Prisma } from '../../src/generated/prisma/client'
import { AppError } from '../../src/app/errors/AppError'
import { MerchantService } from '../../src/app/module/merchant/merchant.service'

const makeDb = (result: unknown) => {
  const findFirst = vi.fn().mockResolvedValue(result)
  return {
    db: { merchant: { findFirst } } as unknown as Prisma.TransactionClient,
    findFirst,
  }
}

describe('MerchantService.get', () => {
  it('returns the merchant with vatRate formatted to two decimals', async () => {
    const now = new Date('2026-12-25T00:00:00.000Z')
    const { db, findFirst } = makeDb({
      id: 'mer_01',
      name: 'Acme BD',
      slug: 'acme-bd',
      email: 'billing@acme.bd',
      phone: '+8801700000000',
      address: 'Dhaka',
      logoUrl: null,
      vatNumber: 'BIN-123',
      defaultCurrency: 'BDT',
      timezone: 'Asia/Dhaka',
      vatRate: new Prisma.Decimal('15'),
      invoicePrefix: 'ACME',
      nextInvoiceSeq: 12,
      invoiceDueDays: 7,
      isSandbox: true,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    })

    const result = await MerchantService.get('mer_01', db)

    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'mer_01', deletedAt: null },
      }),
    )
    expect(result.vatRate).toBe('15.00')
    expect(result.createdAt).toBe(now)
    expect(result.updatedAt).toBe(now)
  })

  it('throws 404 MERCHANT_NOT_FOUND when the merchant does not exist or is deleted', async () => {
    const { db } = makeDb(null)

    await expect(MerchantService.get('missing', db)).rejects.toMatchObject({
      statusCode: 404,
      code: 'MERCHANT_NOT_FOUND',
    } satisfies Partial<AppError>)
  })
})
