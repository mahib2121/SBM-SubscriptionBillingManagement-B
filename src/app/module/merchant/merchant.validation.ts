import { z } from 'zod'
import { Prisma } from '../../../generated/prisma/client'

const vatRate = z
  .union([z.number(), z.string().trim().regex(/^\d+(\.\d{1,2})?$/, 'At most 2 decimal places')])
  .refine(v => {
    const d = new Prisma.Decimal(v)
    return d.gte(0) && d.lte(100)
  }, 'VAT rate must be between 0 and 100')

const isValidTimeZone = (tz: string): boolean => {
  try {
    Intl.DateTimeFormat('en-US', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

export const MerchantValidation = {
  create: z
    .object({
      name: z.string().trim().min(1).max(200),
      email: z
        .string()
        .trim()
        .email()
        .max(254)
        .transform(v => v.toLowerCase())
        .nullable()
        .optional(),
      phone: z.string().trim().max(30).nullable().optional(),
      address: z.string().trim().max(500).nullable().optional(),
      logoUrl: z.string().trim().url().max(500).nullable().optional(),
      vatNumber: z.string().trim().max(80).nullable().optional(),
      defaultCurrency: z
        .string()
        .trim()
        .length(3)
        .regex(/^[A-Za-z]{3}$/, 'Must be a 3-letter ISO currency code')
        .transform(v => v.toUpperCase())
        .default('BDT'),
      timezone: z
        .string()
        .trim()
        .min(1)
        .max(100)
        .refine(isValidTimeZone, 'Invalid IANA timezone')
        .default('Asia/Dhaka'),
      vatRate: vatRate.default(0),
      invoicePrefix: z
        .string()
        .trim()
        .min(1)
        .max(20)
        .transform(v => v.toUpperCase())
        .optional(),
      invoiceDueDays: z.coerce.number().int().min(0).max(365).default(7),
    })
    .strict(),
  update: z
    .object({
      name: z.string().trim().min(1).max(200).optional(),
      email: z
        .string()
        .trim()
        .email()
        .max(254)
        .transform(v => v.toLowerCase())
        .nullable()
        .optional(),
      phone: z.string().trim().max(30).nullable().optional(),
      address: z.string().trim().max(500).nullable().optional(),
      logoUrl: z.string().trim().url().max(500).nullable().optional(),
      vatNumber: z.string().trim().max(80).nullable().optional(),
      defaultCurrency: z
        .string()
        .trim()
        .length(3)
        .regex(/^[A-Za-z]{3}$/, 'Must be a 3-letter ISO currency code')
        .transform(v => v.toUpperCase())
        .optional(),
      timezone: z.string().trim().min(1).max(100).optional(),
      vatRate: vatRate.optional(),
      invoicePrefix: z
        .string()
        .trim()
        .min(1)
        .max(20)
        .transform(v => v.toUpperCase())
        .optional(),
      invoiceDueDays: z.coerce.number().int().min(0).max(365).optional(),
    })
    .strict()
    .refine(v => Object.keys(v).length > 0, 'At least one field is required'),
}
