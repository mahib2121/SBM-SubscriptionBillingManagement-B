// Types shared inside or outside the plan module.
import { z } from "zod";
import { PlanValidation } from "./plan.validation";

export type TPlanCreateInput = z.infer<typeof PlanValidation.create>;
export type TPlanUpdateInput = z.infer<typeof PlanValidation.update>;
export type TPlanListQuery = z.infer<typeof PlanValidation.list>;

/** Subscription statuses that still bill or will bill: counted as "active" on a plan. */
export const LIVE_SUBSCRIPTION_STATUSES = [
  "TRIALING",
  "ACTIVE",
  "PAST_DUE",
  "PAUSED",
] as const;
