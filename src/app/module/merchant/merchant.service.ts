import crypto from 'crypto'
import httpStatus from 'http-status'
import { Prisma } from '../../../generated/prisma/client'
import { AppError } from '../../errors/AppError'
import { prisma } from '../../lib/prisma'
import { logActivity } from '../../utils/activityLog'
import { money } from '../../utils/money'
import { TMerchant, TMerchantCreateInput, TMerchantUpdateInput } from './merchant.interface'

const notFound = () => new AppError(httpStatus.NOT_FOUND, 'Merchant not found', 'MERCHANT_NOT_FOUND')

const slugify = (name: string): string => {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return base || 'merchant'
}

const deriveInvoicePrefix = (name: string): string => {
  const letters = name.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6)
  return letters || 'INV'
}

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

/** Updates the active merchant's editable settings and records an ActivityLog entry. */
const update = async (
  merchantId: string,
  actorUserId: string,
  data: TMerchantUpdateInput,
): Promise<TMerchant> => {
  return prisma.$transaction(async tx => {
    const before = await get(merchantId, tx)
    const updateData: Prisma.MerchantUpdateInput = {
      ...data,
      ...(data.vatRate !== undefined ? { vatRate: money.round(data.vatRate) } : {}),
    }

    const updated = await tx.merchant.update({
      where: { id: before.id },
      data: updateData,
      select: merchantSelect,
    })
    const after = money.formatDeep(updated)

    await logActivity(tx, {
      merchantId,
      actorUserId,
      action: 'merchant.update',
      entityType: 'Merchant',
      entityId: merchantId,
      before,
      after,
    })

    return after
  })
}

/** Creates a new merchant, assigns the caller as OWNER, and logs merchant.create. */
const create = async (actorUserId: string, data: TMerchantCreateInput): Promise<TMerchant> => {
  const baseSlug = slugify(data.name)
  const invoicePrefix = data.invoicePrefix ?? deriveInvoicePrefix(data.name)

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const slug = attempt === 0 ? baseSlug : `${baseSlug}-${crypto.randomBytes(3).toString('hex')}`
    try {
      return await prisma.$transaction(async tx => {
        const existing = await tx.merchant.findUnique({ where: { slug }, select: { id: true } })
        if (existing) {
          const suffix = crypto.randomBytes(3).toString('hex')
          return createWithSlug(tx, actorUserId, data, `${baseSlug}-${suffix}`, invoicePrefix)
        }
        return createWithSlug(tx, actorUserId, data, slug, invoicePrefix)
      })
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002' && attempt < 3) {
        continue
      }
      throw err
    }
  }

  throw new AppError(httpStatus.CONFLICT, 'Could not generate a unique merchant slug', 'MERCHANT_SLUG_CONFLICT')
}

const createWithSlug = async (
  tx: Prisma.TransactionClient,
  actorUserId: string,
  data: TMerchantCreateInput,
  slug: string,
  invoicePrefix: string,
): Promise<TMerchant> => {
  const created = await tx.merchant.create({
    data: {
      name: data.name,
      slug,
      email: data.email ?? null,
      phone: data.phone ?? null,
      address: data.address ?? null,
      logoUrl: data.logoUrl ?? null,
      vatNumber: data.vatNumber ?? null,
      defaultCurrency: data.defaultCurrency ?? 'BDT',
      timezone: data.timezone ?? 'Asia/Dhaka',
      vatRate: money.round(data.vatRate ?? 0),
      invoicePrefix,
      invoiceDueDays: data.invoiceDueDays ?? 7,
      isSandbox: true,
      isActive: true,
    },
    select: merchantSelect,
  })

  await tx.membership.create({
    data: {
      userId: actorUserId,
      merchantId: created.id,
      role: 'OWNER',
    },
  })

  const after = money.formatDeep(created)

  await logActivity(tx, {
    merchantId: created.id,
    actorUserId,
    action: 'merchant.create',
    entityType: 'Merchant',
    entityId: created.id,
    after,
  })

  return after
}

export const MerchantService = {
  create,
  get,
  update,
}
