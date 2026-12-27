import { z } from "zod";

const moneyDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}, "Invalid date");

const idempotencyKey = z
  .string()
  .trim()
  .min(1, "Idempotency-Key cannot be empty")
  .max(255, "Idempotency-Key is too long")
  .regex(/^[\x21-\x7E]+$/, "Idempotency-Key must contain visible ASCII characters");

export const PaymentValidation = {
  payLinkParams: z.object({ id: z.string().trim().min(1).max(100) }),
  idempotencyKey,
  recordManual: z
    .object({
      amount: z.union([
        z.number().positive("Amount must be positive"),
        z.string().trim().regex(/^\d+(\.\d{1,2})?$/, "Amount must be positive with at most 2 decimals"),
      ]),
      method: z.enum(["CARD", "BKASH", "NAGAD", "BANK_TRANSFER", "CASH", "CHEQUE"]),
      reference: z.string().trim().max(255).nullish(),
      note: z.string().trim().max(1000).nullish(),
      paidAt: z
        .union([
          moneyDay,
          z.string().datetime({ offset: true }),
        ])
        .optional(),
    })
    .strict(),
  listQuery: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    status: z.enum(["PENDING", "SUCCEEDED", "FAILED", "REFUNDED"]).optional(),
    gateway: z.enum(["MANUAL", "SSLCOMMERZ", "STRIPE"]).optional(),
    method: z.enum(["CARD", "BKASH", "NAGAD", "BANK_TRANSFER", "CASH", "CHEQUE"]).optional(),
    invoiceId: z.string().trim().min(1).max(100).optional(),
    search: z.string().trim().min(1).max(100).optional(),
    from: moneyDay.optional(),
    to: moneyDay.optional(),
  }),
};
