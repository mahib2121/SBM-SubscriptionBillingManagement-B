import { z } from 'zod'

const id = z.string().min(1)
const status = z.enum(['DRAFT', 'OPEN', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'VOID'])

/** A calendar day, YYYY-MM-DD, read in the merchant's timezone by the service. */
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine(s => !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s), 'Invalid date')

export const InvoiceValidation = {
  id: z.object({ id }),
  list: z
    .object({
      page: z.coerce.number().int().positive().optional(),
      limit: z.coerce.number().int().positive().max(100).optional(),
      search: z.string().trim().min(1).max(100).optional(),
      status: status.optional(),
      customerId: id.optional(),
      subscriptionId: id.optional(),
      from: day.optional(), // issuedAt, inclusive
      to: day.optional(), // issuedAt, inclusive
    })
    .refine(v => !v.from || !v.to || v.from <= v.to, { message: '"from" must not be after "to"', path: ['from'] }),
  void: z.object({ reason: z.string().trim().min(3).max(500) }).strict(),
}

