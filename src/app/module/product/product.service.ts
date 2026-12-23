import httpStatus from 'http-status'
import { AppError } from '../../errors/AppError'
import { Prisma } from '../../../generated/prisma/client'
import { prisma } from '../../lib/prisma'
import { paginationHelper } from '../../utils/pagination'
import { logActivity } from '../../utils/activityLog'
import { money } from '../../utils/money'
import { TProductCreateInput, TProductListQuery, TProductUpdateInput } from './product.interface'

const notFound = () => new AppError(httpStatus.NOT_FOUND, 'Product not found', 'PRODUCT_NOT_FOUND')

/** A product of this merchant that is not deleted, or 404. Pass tx to read inside a transaction. */
const findOwned = async (merchantId: string, id: string, db: Prisma.TransactionClient = prisma) => {
  const product = await db.product.findFirst({ where: { id, merchantId, deletedAt: null } })
  if (!product) throw notFound()
  return product
}

export const ProductService = {
  findOwned,

  async create(merchantId: string, actorUserId: string, data: TProductCreateInput) {
    return prisma.$transaction(async tx => {
      const product = await tx.product.create({ data: { ...data, merchantId } })
      await logActivity(tx, { merchantId, actorUserId, action: 'product.create', entityType: 'Product', entityId: product.id, after: product })
      return product
    })
  },

  async list(merchantId: string, query: TProductListQuery) {
    const pagination = paginationHelper.getPagination(query)
    const where: Prisma.ProductWhereInput = { merchantId, deletedAt: null }
    if (query.status) where.isActive = query.status === 'active'
    if (query.search) where.name = { contains: query.search, mode: 'insensitive' }
    const [data, total] = await prisma.$transaction([
      prisma.product.findMany({ where, skip: pagination.skip, take: pagination.take, orderBy: { createdAt: 'desc' }, include: { _count: { select: { plans: true } } } }),
      prisma.product.count({ where }),
    ])
    return { data, meta: paginationHelper.getMeta(pagination, total) }
  },

  async get(merchantId: string, id: string) {
    const product = await prisma.product.findFirst({
      where: { id, merchantId, deletedAt: null },
      include: { plans: { where: { merchantId }, orderBy: { createdAt: 'desc' } } },
    })
    if (!product) throw notFound()
    return money.formatDeep(product)
  },

  async update(merchantId: string, actorUserId: string, id: string, data: TProductUpdateInput) {
    return prisma.$transaction(async tx => {
      const before = await findOwned(merchantId, id, tx)
      const product = await tx.product.update({ where: { id: before.id }, data })
      await logActivity(tx, { merchantId, actorUserId, action: 'product.update', entityType: 'Product', entityId: id, before, after: product })
      return product
    })
  },

  /** Stops selling the product and all its plans. Existing subscriptions continue. */
  async archive(merchantId: string, actorUserId: string, id: string) {
    return prisma.$transaction(async tx => {
      const before = await findOwned(merchantId, id, tx)
      // Conditional update, so two concurrent archives cannot both succeed.
      const { count } = await tx.product.updateMany({ where: { id, merchantId, isActive: true }, data: { isActive: false } })
      if (count === 0) throw new AppError(httpStatus.CONFLICT, 'Product is already archived', 'PRODUCT_ALREADY_ARCHIVED')

      const plans = await tx.plan.findMany({ where: { merchantId, productId: id, isActive: true }, select: { id: true } })
      const archivedPlanIds = plans.map(p => p.id)
      if (archivedPlanIds.length) {
        await tx.plan.updateMany({ where: { merchantId, id: { in: archivedPlanIds } }, data: { isActive: false } })
      }

      const product = await tx.product.findFirstOrThrow({ where: { id, merchantId } })
      await logActivity(tx, { merchantId, actorUserId, action: 'product.archive', entityType: 'Product', entityId: id, before, after: { ...product, archivedPlanIds } })
      return { ...product, archivedPlanIds }
    })
  },
}
