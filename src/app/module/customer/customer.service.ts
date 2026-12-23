import httpStatus from 'http-status'
import { AppError } from '../../errors/AppError'
import { prisma } from '../../lib/prisma'
import { paginationHelper } from '../../utils/pagination'
import { logActivity } from '../../utils/activityLog'
import { money } from '../../utils/money'

export const CustomerService = {
  async create(merchantId: string, actorUserId: string, data: any) {
    const duplicate = await prisma.customer.findFirst({ where: { merchantId, email: data.email, deletedAt: null }, select: { id: true } })
    if (duplicate) throw new AppError(httpStatus.CONFLICT, 'A customer with this email already exists', 'CUSTOMER_EMAIL_EXISTS')
    return prisma.$transaction(async tx => {
      const customer = await tx.customer.create({ data: { ...data, merchantId } })
      await logActivity(tx, { merchantId, actorUserId, action: 'customer.create', entityType: 'Customer', entityId: customer.id, after: customer })
      return customer
    })
  },
  async list(merchantId: string, query: any) {
    const pagination = paginationHelper.getPagination(query)
    const where: any = { merchantId, deletedAt: null }
    if (query.search) where.OR = [ { name: { contains: query.search, mode: 'insensitive' } }, { email: { contains: query.search, mode: 'insensitive' } }, { company: { contains: query.search, mode: 'insensitive' } } ]
    const [data, total] = await prisma.$transaction([
      prisma.customer.findMany({ where, skip: pagination.skip, take: pagination.take, orderBy: { createdAt: 'desc' }, include: { _count: { select: { subscriptions: true } } } }),
      prisma.customer.count({ where }),
    ])
    return { data, meta: paginationHelper.getMeta(pagination, total) }
  },
  async get(merchantId: string, id: string) {
    const customer = await prisma.customer.findFirst({ where: { id, merchantId, deletedAt: null }, include: { _count: { select: { subscriptions: true, invoices: true } } } })
    if (!customer) throw new AppError(httpStatus.NOT_FOUND, 'Customer not found', 'CUSTOMER_NOT_FOUND')
    return customer
  },
  async update(merchantId: string, actorUserId: string, id: string, data: any) {
    const before = await prisma.customer.findFirst({ where: { id, merchantId, deletedAt: null } })
    if (!before) throw new AppError(httpStatus.NOT_FOUND, 'Customer not found', 'CUSTOMER_NOT_FOUND')
    if (data.email && data.email !== before.email) {
      const duplicate = await prisma.customer.findFirst({ where: { merchantId, email: data.email, deletedAt: null, NOT: { id } } })
      if (duplicate) throw new AppError(httpStatus.CONFLICT, 'A customer with this email already exists', 'CUSTOMER_EMAIL_EXISTS')
    }
    return prisma.$transaction(async tx => {
      const customer = await tx.customer.update({ where: { id }, data })
      await logActivity(tx, { merchantId, actorUserId, action: 'customer.update', entityType: 'Customer', entityId: id, before, after: customer })
      return customer
    })
  },
  async subscriptions(merchantId: string, id: string) {
    const customer = await prisma.customer.findFirst({ where: { id, merchantId, deletedAt: null }, select: { id: true } })
    if (!customer) throw new AppError(httpStatus.NOT_FOUND, 'Customer not found', 'CUSTOMER_NOT_FOUND')
    const subscriptions = await prisma.subscription.findMany({ where: { merchantId, customerId: id }, include: { plan: { select: { id: true, name: true, amount: true, currency: true, interval: true, intervalCount: true } } }, orderBy: { createdAt: 'desc' } })
    return money.formatDeep(subscriptions)
  },
}
