import { z } from 'zod'

const id = z.string().min(1)
const description = z.string().trim().max(2000).nullable().optional()

export const ProductValidation = {
  create: z.object({
    name: z.string().trim().min(1).max(200),
    description,
  }),
  update: z.object({
    name: z.string().trim().min(1).max(200).optional(),
    description,
  }).strict().refine(v => Object.keys(v).length > 0, 'At least one field is required'),
  id: z.object({ id }),
  list: z.object({
    page: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().positive().max(100).optional(),
    search: z.string().trim().max(100).optional(),
    status: z.enum(['active', 'archived']).optional(),
  }),
}
