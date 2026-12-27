import { z } from 'zod'
import { MerchantRole } from '../../../generated/prisma/enums'

export const MemberValidation = {
  id: z.object({ id: z.string().min(1) }),
  list: z.object({
    page: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().positive().max(100).optional(),
    search: z.string().trim().max(100).optional(),
    role: z.enum(MerchantRole).optional(),
  }),
  invite: z.object({
    email: z.string().trim().email().max(254).transform(v => v.toLowerCase()),
    role: z.enum(MerchantRole).default('ADMIN'),
  }),
  updateRole: z.object({
    role: z.enum(MerchantRole),
  }).strict(),
  invitationTokenParam: z.object({
    token: z.string().trim().min(16).max(256),
  }),
  acceptInvitation: z.object({
    token: z.string().trim().min(16).max(256),
  }).strict(),
}
