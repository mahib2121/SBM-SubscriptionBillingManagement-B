import crypto from 'crypto'
import httpStatus from 'http-status'
import { Prisma } from '../../../generated/prisma/client'
import config from '../../config'
import { AppError } from '../../errors/AppError'
import { mailer } from '../../lib/mailer'
import { prisma } from '../../lib/prisma'
import { logActivity } from '../../utils/activityLog'
import { paginationHelper } from '../../utils/pagination'
import { TMemberInviteInput, TMemberListQuery, TMemberUpdateRoleInput } from './member.interface'

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000 // 7 days

const notFound = () => new AppError(httpStatus.NOT_FOUND, 'Member not found', 'MEMBER_NOT_FOUND')

const memberSelect = {
  id: true,
  userId: true,
  role: true,
  createdAt: true,
  updatedAt: true,
  user: {
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      isActive: true,
      lastLoginAt: true,
    },
  },
} satisfies Prisma.MembershipSelect

const invitationSelect = {
  id: true,
  merchantId: true,
  email: true,
  role: true,
  status: true,
  invitedById: true,
  expiresAt: true,
  createdAt: true,
} satisfies Prisma.InvitationSelect

const findOwned = async (merchantId: string, id: string, db: Prisma.TransactionClient = prisma) => {
  const member = await db.membership.findFirst({
    where: { id, merchantId },
    select: memberSelect,
  })
  if (!member) throw notFound()
  return member
}

const ensureNotLastOwner = async (
  merchantId: string,
  member: { role: string },
  db: Prisma.TransactionClient = prisma,
) => {
  if (member.role !== 'OWNER') return
  const ownerCount = await db.membership.count({
    where: { merchantId, role: 'OWNER' },
  })
  if (ownerCount <= 1) {
    throw new AppError(
      httpStatus.UNPROCESSABLE_ENTITY,
      'Merchant must have at least one owner',
      'LAST_OWNER_REQUIRED',
    )
  }
}

const list = async (merchantId: string, query: TMemberListQuery) => {
  const pagination = paginationHelper.getPagination(query)
  const where: Prisma.MembershipWhereInput = {
    merchantId,
    user: { deletedAt: null },
  }

  if (query.role) where.role = query.role
  if (query.search) {
    where.user = {
      deletedAt: null,
      OR: [
        { name: { contains: query.search, mode: 'insensitive' } },
        { email: { contains: query.search, mode: 'insensitive' } },
      ],
    }
  }

  const [data, total] = await prisma.$transaction([
    prisma.membership.findMany({
      where,
      skip: pagination.skip,
      take: pagination.take,
      orderBy: { createdAt: 'desc' },
      select: memberSelect,
    }),
    prisma.membership.count({ where }),
  ])

  return { data, meta: paginationHelper.getMeta(pagination, total) }
}

const invite = async (merchantId: string, actorUserId: string, data: TMemberInviteInput) => {
  const email = data.email.trim().toLowerCase()
  const now = new Date()

  const existingMember = await prisma.membership.findFirst({
    where: {
      merchantId,
      user: { email, deletedAt: null },
    },
    select: { id: true },
  })
  if (existingMember) {
    throw new AppError(
      httpStatus.CONFLICT,
      'User is already a member of this merchant',
      'MEMBER_ALREADY_EXISTS',
    )
  }

  const existingInvite = await prisma.invitation.findFirst({
    where: {
      merchantId,
      email,
      status: 'PENDING',
      expiresAt: { gt: now },
    },
    select: { id: true },
  })
  if (existingInvite) {
    throw new AppError(
      httpStatus.CONFLICT,
      'A pending invitation already exists for this email',
      'INVITATION_ALREADY_EXISTS',
    )
  }

  const rawToken = crypto.randomBytes(32).toString('hex')
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex')
  const expiresAt = new Date(now.getTime() + INVITATION_TTL_MS)

  const invitation = await prisma.$transaction(async tx => {
    const created = await tx.invitation.create({
      data: {
        merchantId,
        email,
        role: data.role,
        tokenHash,
        status: 'PENDING',
        invitedById: actorUserId,
        expiresAt,
      },
      select: invitationSelect,
    })

    await logActivity(tx, {
      merchantId,
      actorUserId,
      action: 'member.invite',
      entityType: 'Invitation',
      entityId: created.id,
      after: created,
    })

    return created
  })

  // Send email outside the transaction so SMTP issues never fail the API call.
  const acceptUrl = config.frontend_url
    ? `${config.frontend_url}/invitations/accept?token=${rawToken}`
    : undefined

  try {
    await mailer.sendMail({
      to: email,
      subject: 'You have been invited to join a team',
      html: acceptUrl
        ? `<p>You have been invited to join a merchant team as <strong>${data.role}</strong>.</p><p><a href="${acceptUrl}">Accept invitation</a></p>`
        : `<p>You have been invited to join a merchant team as <strong>${data.role}</strong>.</p><p>Use token: <code>${rawToken}</code></p>`,
      text: acceptUrl
        ? `You have been invited to join a merchant team as ${data.role}. Accept: ${acceptUrl}`
        : `You have been invited to join a merchant team as ${data.role}. Token: ${rawToken}`,
    })
  } catch (err) {
    console.error('[member.invite] Failed to send invitation email', err)
  }

  return invitation
}

const updateRole = async (
  merchantId: string,
  actorUserId: string,
  id: string,
  data: TMemberUpdateRoleInput,
) => {
  return prisma.$transaction(async tx => {
    const before = await findOwned(merchantId, id, tx)
    if (before.role === data.role) return before

    if (before.role === 'OWNER' && data.role !== 'OWNER') {
      await ensureNotLastOwner(merchantId, before, tx)
    }

    const updated = await tx.membership.update({
      where: { id: before.id },
      data: { role: data.role },
      select: memberSelect,
    })

    await logActivity(tx, {
      merchantId,
      actorUserId,
      action: 'member.updateRole',
      entityType: 'Membership',
      entityId: id,
      before,
      after: updated,
    })

    return updated
  })
}

const remove = async (merchantId: string, actorUserId: string, id: string) => {
  return prisma.$transaction(async tx => {
    const before = await findOwned(merchantId, id, tx)
    await ensureNotLastOwner(merchantId, before, tx)

    await tx.membership.delete({ where: { id: before.id } })

    await logActivity(tx, {
      merchantId,
      actorUserId,
      action: 'member.remove',
      entityType: 'Membership',
      entityId: id,
      before,
    })

    return before
  })
}

export const MemberService = {
  findOwned,
  list,
  invite,
  updateRole,
  remove,
}
