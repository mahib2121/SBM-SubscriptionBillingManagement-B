import httpStatus from 'http-status'
import { AppError } from '../../errors/AppError'
import { Prisma } from '../../../generated/prisma/client'
import { prisma } from '../../lib/prisma'
import { paginationHelper } from '../../utils/pagination'
import { logActivity } from '../../utils/activityLog'
import { money } from '../../utils/money'
import { ProductService } from '../product/product.service'
import { LIVE_SUBSCRIPTION_STATUSES, TPlanCreateInput, TPlanListQuery, TPlanUpdateInput } from './plan.interface'

const notFound = () => new AppError(httpStatus.NOT_FOUND, 'Plan not found', 'PLAN_NOT_FOUND')

const productSummary = { select: { id: true, name: true, isActive: true } } as const

export const PlanService = {
  async create(merchantId: string, actorUserId: string, input: TPlanCreateInput) {
    return prisma.$transaction(async tx => {
      const product = await ProductService.findOwned(merchantId, input.productId, tx)
      if (!product.isActive) throw new AppError(httpStatus.UNPROCESSABLE_ENTITY, 'Cannot add a plan to an archived product', 'PRODUCT_INACTIVE')

      let currency = input.currency
      if (!currency) {
        const merchant = await tx.merchant.findUniqueOrThrow({ where: { id: merchantId }, select: { defaultCurrency: true } })
        currency = merchant.defaultCurrency
      }

      const plan = await tx.plan.create({
        data: {
          merchantId,
          productId: product.id,
          name: input.name,
          amount: new Prisma.Decimal(input.amount),
          currency,
          interval: input.interval,
          intervalCount: input.intervalCount,
          trialDays: input.trialDays,
          setupFee: new Prisma.Decimal(input.setupFee),
        },
        include: { product: productSummary },
      })
      await logActivity(tx, { merchantId, actorUserId, action: 'plan.create', entityType: 'Plan', entityId: plan.id, after: plan })
      return money.formatDeep(plan)
    })
  },

  async list(merchantId: string, query: TPlanListQuery) {
    const pagination = paginationHelper.getPagination(query)
    const where: Prisma.PlanWhereInput = { merchantId }
    if (query.status) where.isActive = query.status === 'active'
    if (query.productId) where.productId = query.productId
    if (query.interval) where.interval = query.interval
    if (query.search) where.name = { contains: query.search, mode: 'insensitive' }
    const [data, total] = await prisma.$transaction([
      prisma.plan.findMany({ where, skip: pagination.skip, take: pagination.take, orderBy: { createdAt: 'desc' }, include: { product: productSummary } }),
      prisma.plan.count({ where }),
    ])
    return { data: money.formatDeep(data), meta: paginationHelper.getMeta(pagination, total) }
  },

  async get(merchantId: string, id: string) {
    const plan = await prisma.plan.findFirst({
      where: { id, merchantId },
      include: {
        product: productSummary,
        _count: { select: { subscriptions: { where: { merchantId, status: { in: [...LIVE_SUBSCRIPTION_STATUSES] } } } } },
      },
    })
    if (!plan) throw notFound()
    const { _count, ...rest } = plan
    return money.formatDeep({ ...rest, activeSubscriptions: _count.subscriptions })
  },

  /** Price changes apply to new subscriptions only: each subscription keeps its own copy of the price. */
  async update(merchantId: string, actorUserId: string, id: string, input: TPlanUpdateInput) {
    return prisma.$transaction(async tx => {
      const before = await tx.plan.findFirst({ where: { id, merchantId } })
      if (!before) throw notFound()

      const data: Prisma.PlanUpdateInput = {}
      if (input.name !== undefined) data.name = input.name
      if (input.trialDays !== undefined) data.trialDays = input.trialDays
      if (input.amount !== undefined) data.amount = new Prisma.Decimal(input.amount)
      if (input.setupFee !== undefined) data.setupFee = new Prisma.Decimal(input.setupFee)

      const plan = await tx.plan.update({ where: { id: before.id }, data, include: { product: productSummary } })
      await logActivity(tx, { merchantId, actorUserId, action: 'plan.update', entityType: 'Plan', entityId: id, before, after: plan })
      return money.formatDeep(plan)
    })
  },

  /** Stops selling the plan. Existing subscriptions continue to renew on it. */
  async archive(merchantId: string, actorUserId: string, id: string) {
    return prisma.$transaction(async tx => {
      const before = await tx.plan.findFirst({ where: { id, merchantId } })
      if (!before) throw notFound()
      // Conditional update, so two concurrent archives cannot both succeed.
      const { count } = await tx.plan.updateMany({ where: { id, merchantId, isActive: true }, data: { isActive: false } })
      if (count === 0) throw new AppError(httpStatus.CONFLICT, 'Plan is already archived', 'PLAN_ALREADY_ARCHIVED')

      const plan = await tx.plan.findFirstOrThrow({ where: { id, merchantId }, include: { product: productSummary } })
      await logActivity(tx, { merchantId, actorUserId, action: 'plan.archive', entityType: 'Plan', entityId: id, before, after: plan })
      return money.formatDeep(plan)
    })
  },
}
