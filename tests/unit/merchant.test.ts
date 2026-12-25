import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Prisma } from '../../src/generated/prisma/client'
import { AppError } from '../../src/app/errors/AppError'
import { MerchantValidation } from '../../src/app/module/merchant/merchant.validation'

const mockMerchantFindFirst = vi.fn()
const mockMerchantUpdate = vi.fn()
const mockActivityLogCreate = vi.fn()
const mockTransaction = vi.fn()

vi.mock('../../src/app/lib/prisma', () => ({
  prisma: {
    merchant: {
      findFirst: (...args: unknown[]) => mockMerchantFindFirst(...args),
      update: (...args: unknown[]) => mockMerchantUpdate(...args),
    },
    $transaction: (...args: unknown[]) => mockTransaction(...args),
  },
}))

const { MerchantService } = await import('../../src/app/module/merchant/merchant.service')

const makeDb = (result: unknown) => {
  const findFirst = vi.fn().mockResolvedValue(result)
  return {
    db: { merchant: { findFirst } } as unknown as Prisma.TransactionClient,
    findFirst,
  }
}

const sampleMerchant = (vatRate = '15') => {
  const now = new Date('2026-12-25T00:00:00.000Z')
  return {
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
    vatRate: new Prisma.Decimal(vatRate),
    invoicePrefix: 'ACME',
    nextInvoiceSeq: 12,
    invoiceDueDays: 7,
    isSandbox: true,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('MerchantValidation.update', () => {
  it('normalizes currency, invoicePrefix, and email', () => {
    const parsed = MerchantValidation.update.parse({
      email: ' Billing@Acme.BD ',
      defaultCurrency: 'usd',
      invoicePrefix: 'inv',
      vatRate: '7.5',
      invoiceDueDays: '14',
    })
    expect(parsed).toEqual({
      email: 'billing@acme.bd',
      defaultCurrency: 'USD',
      invoicePrefix: 'INV',
      vatRate: '7.5',
      invoiceDueDays: 14,
    })
  })

  it('rejects empty body, immutable fields, and out-of-range vatRate', () => {
    expect(MerchantValidation.update.safeParse({}).success).toBe(false)
    expect(MerchantValidation.update.safeParse({ slug: 'new-slug' }).success).toBe(false)
    expect(MerchantValidation.update.safeParse({ isActive: false }).success).toBe(false)
    expect(MerchantValidation.update.safeParse({ nextInvoiceSeq: 1 }).success).toBe(false)
    expect(MerchantValidation.update.safeParse({ vatRate: 101 }).success).toBe(false)
    expect(MerchantValidation.update.safeParse({ vatRate: '12.345' }).success).toBe(false)
  })
})

describe('MerchantService.get', () => {
  it('returns the merchant with vatRate formatted to two decimals', async () => {
    const raw = sampleMerchant('15')
    const { db, findFirst } = makeDb(raw)

    const result = await MerchantService.get('mer_01', db)

    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'mer_01', deletedAt: null },
      }),
    )
    expect(result.vatRate).toBe('15.00')
    expect(result.createdAt).toBe(raw.createdAt)
    expect(result.updatedAt).toBe(raw.updatedAt)
  })

  it('throws 404 MERCHANT_NOT_FOUND when the merchant does not exist or is deleted', async () => {
    const { db } = makeDb(null)

    await expect(MerchantService.get('missing', db)).rejects.toMatchObject({
      statusCode: 404,
      code: 'MERCHANT_NOT_FOUND',
    } satisfies Partial<AppError>)
  })
})

describe('MerchantService.update', () => {
  it('updates editable settings, rounds vatRate to Decimal, and writes ActivityLog', async () => {
    const beforeRaw = sampleMerchant('15')
    const afterRaw = { ...beforeRaw, name: 'Acme New', vatRate: new Prisma.Decimal('7.5') }
    mockMerchantFindFirst.mockResolvedValue(beforeRaw)
    mockMerchantUpdate.mockResolvedValue(afterRaw)
    mockActivityLogCreate.mockResolvedValue({ id: 'act_01' })
    mockTransaction.mockImplementation(async fn =>
      fn({
        merchant: { findFirst: mockMerchantFindFirst, update: mockMerchantUpdate },
        activityLog: { create: mockActivityLogCreate },
      }),
    )

    const result = await MerchantService.update('mer_01', 'usr_owner', {
      name: 'Acme New',
      vatRate: '7.5',
    })

    expect(mockMerchantUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'mer_01' },
        data: { name: 'Acme New', vatRate: new Prisma.Decimal('7.50') },
      }),
    )
    expect(mockActivityLogCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          merchantId: 'mer_01',
          actorUserId: 'usr_owner',
          action: 'merchant.update',
          entityType: 'Merchant',
          entityId: 'mer_01',
        }),
      }),
    )
    expect(result.name).toBe('Acme New')
    expect(result.vatRate).toBe('7.50')
  })

  it('throws 404 MERCHANT_NOT_FOUND when updating a missing merchant', async () => {
    mockMerchantFindFirst.mockResolvedValue(null)
    mockTransaction.mockImplementation(async fn =>
      fn({
        merchant: { findFirst: mockMerchantFindFirst, update: mockMerchantUpdate },
        activityLog: { create: mockActivityLogCreate },
      }),
    )

    await expect(
      MerchantService.update('missing', 'usr_owner', { name: 'X' }),
    ).rejects.toMatchObject({ statusCode: 404, code: 'MERCHANT_NOT_FOUND' })
    expect(mockMerchantUpdate).not.toHaveBeenCalled()
  })
})
