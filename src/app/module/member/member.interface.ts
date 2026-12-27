import { MerchantRole } from '../../../generated/prisma/enums'

// Types shared inside or outside the member module.

export type TMemberListQuery = {
  page?: number | string
  limit?: number | string
  search?: string
  role?: MerchantRole
}

export type TMemberInviteInput = {
  email: string
  role: MerchantRole
}

export type TMemberUpdateRoleInput = {
  role: MerchantRole
}

export type TAcceptInvitationInput = {
  token: string
}
