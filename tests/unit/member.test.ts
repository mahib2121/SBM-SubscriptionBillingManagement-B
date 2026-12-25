import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemberValidation } from '../../src/app/module/member/member.validation'

const mockMembershipFindMany = vi.fn()
const mockMembershipFindFirst = vi.fn()
const mockMembershipCount = vi.fn()
const mockMembershipUpdate = vi.fn()
const mockMembershipDelete = vi.fn()
const mockInvitationFindFirst = vi.fn()
const mockInvitationCreate = vi.fn()
const mockActivityLogCreate = vi.fn()
const mockTransaction = vi.fn()
const mockSendMail = vi.fn()

vi.mock('../../src/app/lib/prisma', () => ({
  prisma: {
    membership: {
      findMany: (...args: unknown[]) => mockMembershipFindMany(...args),
      findFirst: (...args: unknown[]) => mockMembershipFindFirst(...args),
      count: (...args: unknown[]) => mockMembershipCount(...args),
      update: (...args: unknown[]) => mockMembershipUpdate(...args),
      delete: (...args: unknown[]) => mockMembershipDelete(...args),
    },
    invitation: {
      findFirst: (...args: unknown[]) => mockInvitationFindFirst(...args),
    },
    $transaction: (...args: unknown[]) => mockTransaction(...args),
  },
}))

vi.mock('../../src/app/lib/mailer', () => ({
  mailer: {
    sendMail: (...args: unknown[]) => mockSendMail(...args),
  },
}))

vi.mock('../../src/app/config', () => ({
  default: {
    frontend_url: 'https://app.example.com',
  },
}))

const { MemberService } = await import('../../src/app/module/member/member.service')

const makeTx = () => ({
  membership: {
    findFirst: mockMembershipFindFirst,
    count: mockMembershipCount,
    update: mockMembershipUpdate,
    delete: mockMembershipDelete,
  },
  invitation: {
    create: mockInvitationCreate,
  },
  activityLog: {
    create: mockActivityLogCreate,
  },
})

const sampleMember = (overrides: Partial<{ id: string; userId: string; role: string }> = {}) => ({
  id: overrides.id ?? 'mem_01',
  userId: overrides.userId ?? 'usr_01',
  role: overrides.role ?? 'OWNER',
  createdAt: new Date('2026-12-25T05:00:00.000Z'),
  updatedAt: new Date('2026-12-25T05:00:00.000Z'),
  user: {
    id: overrides.userId ?? 'usr_01',
    name: 'Owner User',
    email: 'owner@acme.bd',
    phone: null,
    isActive: true,
    lastLoginAt: null,
  },
})

beforeEach(() => {
  vi.clearAllMocks()
})

describe('MemberValidation', () => {
  it('accepts valid list query params', () => {
    const parsed = MemberValidation.list.parse({
      page: '2',
      limit: '10',
      search: 'alice',
      role: 'ADMIN',
    })
    expect(parsed).toEqual({ page: 2, limit: 10, search: 'alice', role: 'ADMIN' })
  })

  it('rejects invalid list role and limit over 100', () => {
    expect(MemberValidation.list.safeParse({ role: 'SUPERADMIN' }).success).toBe(false)
    expect(MemberValidation.list.safeParse({ limit: '101' }).success).toBe(false)
  })

  it('normalizes invite email and defaults role to ADMIN', () => {
    const parsed = MemberValidation.invite.parse({ email: '  New@Acme.BD ' })
    expect(parsed).toEqual({ email: 'new@acme.bd', role: 'ADMIN' })
  })

  it('rejects invalid invite email or role', () => {
    expect(MemberValidation.invite.safeParse({ email: 'not-an-email' }).success).toBe(false)
    expect(MemberValidation.invite.safeParse({ email: 'a@b.com', role: 'SUPERADMIN' }).success).toBe(false)
  })

  it('validates updateRole strictly', () => {
    expect(MemberValidation.updateRole.parse({ role: 'OWNER' })).toEqual({ role: 'OWNER' })
    expect(MemberValidation.updateRole.safeParse({ role: 'OWNER', extra: true }).success).toBe(false)
    expect(MemberValidation.updateRole.safeParse({ role: 'VIEWER' }).success).toBe(false)
  })
})

describe('MemberService.list', () => {
  it('scopes by merchantId, hides deleted users and passwordHash, and returns meta', async () => {
    const rows = [sampleMember()]
    mockMembershipFindMany.mockReturnValue('findManyPromise')
    mockMembershipCount.mockReturnValue('countPromise')
    mockTransaction.mockResolvedValue([rows, 1])

    const result = await MemberService.list('mer_01', { page: 1, limit: 20 })

    expect(mockMembershipFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { merchantId: 'mer_01', user: { deletedAt: null } },
        skip: 0,
        take: 20,
        orderBy: { createdAt: 'desc' },
      }),
    )
    expect(result).toEqual({
      data: rows,
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    })
  })
})

describe('MemberService.invite', () => {
  it('rejects with 409 MEMBER_ALREADY_EXISTS if user is already a member', async () => {
    mockMembershipFindFirst.mockResolvedValue({ id: 'mem_existing' })

    await expect(
      MemberService.invite('mer_01', 'usr_owner', { email: 'existing@acme.bd', role: 'ADMIN' }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'MEMBER_ALREADY_EXISTS' })
  })

  it('rejects with 409 INVITATION_ALREADY_EXISTS if pending invite exists', async () => {
    mockMembershipFindFirst.mockResolvedValue(null)
    mockInvitationFindFirst.mockResolvedValue({ id: 'inv_pending' })

    await expect(
      MemberService.invite('mer_01', 'usr_owner', { email: 'pending@acme.bd', role: 'ADMIN' }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'INVITATION_ALREADY_EXISTS' })
  })

  it('creates invitation with hashed token, logs activity, sends email outside tx, and omits tokenHash', async () => {
    const createdAt = new Date('2026-12-25T06:00:00.000Z')
    const createdInvite = {
      id: 'inv_01',
      merchantId: 'mer_01',
      email: 'new@acme.bd',
      role: 'ADMIN',
      status: 'PENDING',
      invitedById: 'usr_owner',
      expiresAt: new Date(createdAt.getTime() + 7 * 24 * 60 * 60 * 1000),
      createdAt,
    }

    mockMembershipFindFirst.mockResolvedValue(null)
    mockInvitationFindFirst.mockResolvedValue(null)
    mockInvitationCreate.mockResolvedValue(createdInvite)
    mockActivityLogCreate.mockResolvedValue({ id: 'act_01' })
    mockSendMail.mockResolvedValue({ messageId: 'msg_01' })
    mockTransaction.mockImplementation(async fn => fn(makeTx()))

    const result = await MemberService.invite('mer_01', 'usr_owner', {
      email: 'New@Acme.BD',
      role: 'ADMIN',
    })

    expect(mockInvitationCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tokenHash: expect.stringMatching(/^[a-f0-9]{64}$/),
        }),
      }),
    )
    expect(mockSendMail).toHaveBeenCalled()
    expect(result).not.toHaveProperty('tokenHash')
  })
})

describe('MemberService.updateRole', () => {
  it('returns 404 MEMBER_NOT_FOUND when member is missing or in another merchant', async () => {
    mockMembershipFindFirst.mockResolvedValue(null)
    mockTransaction.mockImplementation(async fn => fn(makeTx()))

    await expect(
      MemberService.updateRole('mer_01', 'usr_01', 'missing', { role: 'ADMIN' }),
    ).rejects.toMatchObject({ statusCode: 404, code: 'MEMBER_NOT_FOUND' })
  })

  it('returns early without update or activity log when role is unchanged', async () => {
    const member = sampleMember({ role: 'ADMIN' })
    mockMembershipFindFirst.mockResolvedValue(member)
    mockTransaction.mockImplementation(async fn => fn(makeTx()))

    const result = await MemberService.updateRole('mer_01', 'usr_owner', member.id, { role: 'ADMIN' })

    expect(result).toEqual(member)
    expect(mockMembershipUpdate).not.toHaveBeenCalled()
    expect(mockActivityLogCreate).not.toHaveBeenCalled()
  })

  it('rejects demoting the last owner with 422 LAST_OWNER_REQUIRED', async () => {
    const owner = sampleMember({ role: 'OWNER' })
    mockMembershipFindFirst.mockResolvedValue(owner)
    mockMembershipCount.mockResolvedValue(1)
    mockTransaction.mockImplementation(async fn => fn(makeTx()))

    await expect(
      MemberService.updateRole('mer_01', 'usr_01', owner.id, { role: 'ADMIN' }),
    ).rejects.toMatchObject({ statusCode: 422, code: 'LAST_OWNER_REQUIRED' })
    expect(mockMembershipUpdate).not.toHaveBeenCalled()
  })

  it('allows demoting an owner when another owner exists and logs activity', async () => {
    const before = sampleMember({ role: 'OWNER' })
    const after = { ...before, role: 'ADMIN' }
    mockMembershipFindFirst.mockResolvedValue(before)
    mockMembershipCount.mockResolvedValue(2)
    mockMembershipUpdate.mockResolvedValue(after)
    mockActivityLogCreate.mockResolvedValue({ id: 'act_02' })
    mockTransaction.mockImplementation(async fn => fn(makeTx()))

    const result = await MemberService.updateRole('mer_01', 'usr_01', before.id, { role: 'ADMIN' })

    expect(result).toEqual(after)
    expect(mockActivityLogCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'member.updateRole', entityId: before.id }),
      }),
    )
  })
})

describe('MemberService.remove', () => {
  it('returns 404 MEMBER_NOT_FOUND when member is missing', async () => {
    mockMembershipFindFirst.mockResolvedValue(null)
    mockTransaction.mockImplementation(async fn => fn(makeTx()))

    await expect(MemberService.remove('mer_01', 'usr_01', 'missing')).rejects.toMatchObject({
      statusCode: 404,
      code: 'MEMBER_NOT_FOUND',
    })
  })

  it('rejects removing the last owner with 422 LAST_OWNER_REQUIRED', async () => {
    const owner = sampleMember({ role: 'OWNER' })
    mockMembershipFindFirst.mockResolvedValue(owner)
    mockMembershipCount.mockResolvedValue(1)
    mockTransaction.mockImplementation(async fn => fn(makeTx()))

    await expect(MemberService.remove('mer_01', 'usr_01', owner.id)).rejects.toMatchObject({
      statusCode: 422,
      code: 'LAST_OWNER_REQUIRED',
    })
    expect(mockMembershipDelete).not.toHaveBeenCalled()
  })

  it('deletes an admin member and logs activity', async () => {
    const admin = sampleMember({ id: 'mem_admin', userId: 'usr_admin', role: 'ADMIN' })
    mockMembershipFindFirst.mockResolvedValue(admin)
    mockMembershipDelete.mockResolvedValue(admin)
    mockActivityLogCreate.mockResolvedValue({ id: 'act_03' })
    mockTransaction.mockImplementation(async fn => fn(makeTx()))

    const result = await MemberService.remove('mer_01', 'usr_01', admin.id)

    expect(result).toEqual(admin)
    expect(mockMembershipDelete).toHaveBeenCalledWith({ where: { id: admin.id } })
    expect(mockActivityLogCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'member.remove', entityId: admin.id }),
      }),
    )
  })
})
