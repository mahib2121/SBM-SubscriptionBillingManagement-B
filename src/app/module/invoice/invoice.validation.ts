import { z } from "zod";

const STATUSES = ["DRAFT", "OPEN", "PAID", "PARTIALLY_PAID", "OVERDUE", "VOID"] as const;

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").refine(
  (s) => !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s),
  "Invalid date",
);

const listQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(STATUSES).optional(),
  search: z.string().trim().min(1).max(100).optional(),
  customerId: z.string().optional(),
  subscriptionId: z.string().optional(),
  from: day.optional(), // issuedAt, in the merchant's timezone
  to: day.optional(),
});

const voidBody = z.object({ reason: z.string().trim().min(3).max(500) });

export const InvoiceValidations = { listQuery, voidBody };
