import httpStatus from 'http-status'
import { Prisma } from '../../../generated/prisma/client'
import { AppError } from '../../errors/AppError'
import { prisma } from '../../lib/prisma'
import { paginationHelper } from '../../utils/pagination'
import { zonedTimeToUtc } from '../../utils/timezone'
import type { IActivityListQuery } from './activity.interface'

const localDayStartUtc = (day: string, timeZone: string): Date => {
  const [year, month, date] = day.split('-').map(Number)
  return zonedTimeToUtc({ year, month, day: date, hour: 0, minute: 0, second: 0, millisecond: 0 }, timeZone)
}

const localDayEndUtc = (day: string, timeZone: string): Date => {
  const [year, month, date] = day.split('-').map(Number)
  return zonedTimeToUtc({ year, month, day: date, hour: 23, minute: 59, second: 59, millisecond: 999 }, timeZone)
}

const list = async (merchantId: string, query: IActivityListQuery) => {
  const pagination = paginationHelper.getPagination(query)
  const where: Prisma.ActivityLogWhereInput = { merchantId }

  if (query.actorUserId) {
    where.actorUserId = query.actorUserId
  }

  if (query.entityType) {
    const normalized = query.entityType.trim().toLowerCase()
    if (normalized === 'member' || normalized === 'membership') {
      where.OR = [
        { entityType: { equals: 'Member', mode: 'insensitive' } },
        { entityType: { equals: 'Membership', mode: 'insensitive' } },
      ]
    } else {
      where.entityType = { equals: query.entityType.trim(), mode: 'insensitive' }
    }
  }

  if (query.action) {
    where.action = { contains: query.action.trim(), mode: 'insensitive' }
  }

  if (query.from || query.to) {
    if (query.from && query.to && query.from > query.to) {
      throw new AppError(httpStatus.BAD_REQUEST, 'from must not be after to', 'INVALID_DATE_RANGE')
    }
    const merchant = await prisma.merchant.findUnique({
      where: { id: merchantId },
      select: { timezone: true },
    })
    if (!merchant) {
      throw new AppError(httpStatus.NOT_FOUND, 'Merchant not found', 'MERCHANT_NOT_FOUND')
    }
    where.createdAt = {
      ...(query.from ? { gte: localDayStartUtc(query.from, merchant.timezone) } : {}),
      ...(query.to ? { lte: localDayEndUtc(query.to, merchant.timezone) } : {}),
    }
  }

  const [data, total] = await prisma.$transaction([
    prisma.activityLog.findMany({
      where,
      skip: pagination.skip,
      take: pagination.take,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: {
        actor: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    }),
    prisma.activityLog.count({ where }),
  ])

  return {
    data,
    meta: paginationHelper.getMeta(pagination, total),
  }
}

export const ActivityService = {
  list,
}
