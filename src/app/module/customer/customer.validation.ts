import { z } from 'zod'

const id = z.string().min(1)
const optionalText = (max: number) => z.string().trim().max(max).nullable().optional()

export const CustomerValidation = {
  create: z.object({
    name: z.string().trim().min(1).max(160),
    email: z.string().trim().email().max(254).transform(v => v.toLowerCase()),
    phone: optionalText(30),
    company: optionalText(160),
    billingAddress: optionalText(500),
    vatNumber: optionalText(80),
  }),
  update: z.object({
    name: z.string().trim().min(1).max(160).optional(),
    email: z.string().trim().email().max(254).transform(v => v.toLowerCase()).optional(),
    phone: optionalText(30),
    company: optionalText(160),
    billingAddress: optionalText(500),
    vatNumber: optionalText(80),
  }).refine(v => Object.keys(v).length > 0, 'At least one field is required'),
  id: z.object({ id }),
  list: z.object({
    page: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().positive().max(100).optional(),
    search: z.string().trim().max(100).optional(),
  }),
}
