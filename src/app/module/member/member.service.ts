import crypto from 'crypto'
import httpStatus from 'http-status'
import { Prisma } from '../../../generated/prisma/client'
import config from '../../config'
import { AppError } from '../../errors/AppError'
import { prisma } from '../../lib/prisma'
import { logActivity } from '../../utils/activityLog'
import { paginationHelper } from '../../utils/pagination'
import { NotificationService } from '../notification/notification.service'
import { TMemberInviteInput, TMemberListQuery, TMemberUpdateRoleInput } from './member.interface'

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000 // 7 days

const hashInvitationToken = (rawToken: string): string =>
  crypto.createHash('sha256').update(rawToken).digest('hex')

const notFound = () => new AppError(httpStatus.NOT_FOUND, 'Member not found', 'MEMBER_NOT_FOUND')
const invitationNotFound = () =>
  new AppError(httpStatus.NOT_FOUND, 'Invitation not found', 'INVITATION_NOT_FOUND')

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
  const tokenHash = hashInvitationToken(rawToken)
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
    await NotificationService.sendEmail({
      merchantId,
      type: 'TEAM_INVITATION',
      recipient: email,
      relatedEntityType: 'Invitation',
      relatedEntityId: invitation.id,
      mail: {
        subject: 'You have been invited to join a team',
        html: acceptUrl
          ? `<p>You have been invited to join a merchant team as <strong>${data.role}</strong>.</p><p><a href="${acceptUrl}">Accept invitation</a></p>`
          : `<p>You have been invited to join a merchant team as <strong>${data.role}</strong>.</p><p>Use token: <code>${rawToken}</code></p>`,
        text: acceptUrl
          ? `You have been invited to join a merchant team as ${data.role}. Accept: ${acceptUrl}`
          : `You have been invited to join a merchant team as ${data.role}. Token: ${rawToken}`,
      },
    })
  } catch (err) {
    console.error('[member.invite] Failed to send invitation email', err)
  }

  return invitation
}

const getInvitationByToken = async (rawToken: string) => {
  const tokenHash = hashInvitationToken(rawToken.trim())
  const invitation = await prisma.invitation.findUnique({
    where: { tokenHash },
    select: {
      id: true,
      merchantId: true,
      email: true,
      role: true,
      status: true,
      expiresAt: true,
      createdAt: true,
      merchant: {
        select: { id: true, name: true, slug: true, isActive: true, deletedAt: true },
      },
      invitedBy: {
        select: { id: true, name: true, email: true },
      },
    },
  })

  if (!invitation || !invitation.merchant.isActive || invitation.merchant.deletedAt) {
    throw invitationNotFound()
  }

  let status = invitation.status
  if (status === 'PENDING' && invitation.expiresAt.getTime() <= Date.now()) {
    status = 'EXPIRED'
    await prisma.invitation.updateMany({
      where: { id: invitation.id, status: 'PENDING' },
      data: { status: 'EXPIRED' },
    })
  }

  return {
    id: invitation.id,
    email: invitation.email,
    role: invitation.role,
    status,
    expiresAt: invitation.expiresAt,
    merchant: {
      id: invitation.merchant.id,
      name: invitation.merchant.name,
    },
    invitedBy: {
      name: invitation.invitedBy.name,
      email: invitation.invitedBy.email,
    },
  }
}

const acceptInvitation = async (
  actor: { userId: string; email: string },
  rawToken: string,
) => {
  const tokenHash = hashInvitationToken(rawToken.trim())
  const now = new Date()

  // First check existence & lazy expiry outside the rollback-throwing path so EXPIRED persists.
  const preview = await prisma.invitation.findUnique({
    where: { tokenHash },
    select: {
      id: true,
      status: true,
      expiresAt: true,
      merchant: { select: { isActive: true, deletedAt: true } },
    },
  })

  if (!preview || !preview.merchant.isActive || preview.merchant.deletedAt) {
    throw invitationNotFound()
  }

  if (preview.status === 'PENDING' && preview.expiresAt.getTime() <= now.getTime()) {
    await prisma.invitation.updateMany({
      where: { id: preview.id, status: 'PENDING' },
      data: { status: 'EXPIRED' },
    })
    throw new AppError(httpStatus.GONE, 'This invitation has expired', 'INVITATION_EXPIRED')
  }

  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "invitations" WHERE "id" = ${preview.id} FOR UPDATE`
    const invitation = await tx.invitation.findUnique({
      where: { id: preview.id },
      include: {
        merchant: { select: { id: true, name: true, slug: true, isActive: true, deletedAt: true } },
      },
    })

    if (!invitation || !invitation.merchant.isActive || invitation.merchant.deletedAt) {
      throw invitationNotFound()
    }

    if (invitation.status === 'EXPIRED' || (invitation.status === 'PENDING' && invitation.expiresAt.getTime() <= now.getTime())) {
      throw new AppError(httpStatus.GONE, 'This invitation has expired', 'INVITATION_EXPIRED')
    }

    if (invitation.status !== 'PENDING') {
      throw new AppError(
        httpStatus.CONFLICT,
        'This invitation has already been used or revoked',
        'INVITATION_NOT_PENDING',
      )
    }

    if (actor.email.trim().toLowerCase() !== invitation.email.trim().toLowerCase()) {
      throw new AppError(
        httpStatus.FORBIDDEN,
        'You must be logged in with the invited email address to accept this invitation',
        'INVITATION_EMAIL_MISMATCH',
      )
    }

    const existingMember = await tx.membership.findUnique({
      where: {
        userId_merchantId: {
          userId: actor.userId,
          merchantId: invitation.merchantId,
        },
      },
      select: { id: true },
    })

    if (existingMember) {
      throw new AppError(
        httpStatus.CONFLICT,
        'You are already a member of this merchant',
        'MEMBER_ALREADY_EXISTS',
      )
    }

    const updatedInvite = await tx.invitation.update({
      where: { id: invitation.id },
      data: {
        status: 'ACCEPTED',
        acceptedAt: now,
      },
    })

    const membership = await tx.membership.create({
      data: {
        userId: actor.userId,
        merchantId: invitation.merchantId,
        role: invitation.role,
      },
      select: {
        id: true,
        userId: true,
        merchantId: true,
        role: true,
        createdAt: true,
        merchant: {
          select: { id: true, name: true, slug: true },
        },
      },
    })

    await logActivity(tx, {
      merchantId: invitation.merchantId,
      actorUserId: actor.userId,
      action: 'member.accept_invitation',
      entityType: 'Membership',
      entityId: membership.id,
      after: { membership, invitationId: updatedInvite.id },
    })

    return { membership }
  })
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
  getInvitationByToken,
  acceptInvitation,
}
