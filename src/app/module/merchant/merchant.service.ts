import httpStatus from 'http-status'
import { Prisma } from '../../../generated/prisma/client'
import { AppError } from '../../errors/AppError'
import { prisma } from '../../lib/prisma'
import { money } from '../../utils/money'
import { TMerchant } from './merchant.interface'

const notFound = () => new AppError(httpStatus.NOT_FOUND, 'Merchant not found', 'MERCHANT_NOT_FOUND')

const merchantSelect = {
  id: true,
  name: true,
  slug: true,
  email: true,
  phone: true,
  address: true,
  logoUrl: true,
  vatNumber: true,
  defaultCurrency: true,
  timezone: true,
  vatRate: true,
  invoicePrefix: true,
  nextInvoiceSeq: true,
  invoiceDueDays: true,
  isSandbox: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.MerchantSelect

/** Returns the active merchant's profile and billing settings, or 404. */
const get = async (merchantId: string, db: Prisma.TransactionClient = prisma): Promise<TMerchant> => {
  const merchant = await db.merchant.findFirst({
    where: { id: merchantId, deletedAt: null },
    select: merchantSelect,
  })
  if (!merchant) throw notFound()
  return money.formatDeep(merchant)
}

export const MerchantService = {
  get,
}
