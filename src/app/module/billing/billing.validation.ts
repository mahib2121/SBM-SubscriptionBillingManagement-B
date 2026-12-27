import { z } from 'zod'

export const BillingValidation = {
  advanceClock: z
    .object({
      advanceDays: z.coerce.number().int().min(1).max(365),
    })
    .strict(),
}
