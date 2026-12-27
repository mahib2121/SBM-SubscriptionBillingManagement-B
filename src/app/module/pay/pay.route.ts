import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { validateRequest } from "../../middleware/validateRequest";
import { PayController } from "./pay.controller";
import { PayValidation } from "./pay.validation";

// Public routes (no auth): the unguessable payToken is the only key, so limit guessing and abuse.
const viewLimiter = rateLimit({
  windowMs: 60_000,
  limit: 60,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { success: false, error: { code: "RATE_LIMITED", message: "Too many requests" } },
});

const checkoutLimiter = rateLimit({
  windowMs: 60_000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { success: false, error: { code: "RATE_LIMITED", message: "Too many checkout attempts" } },
});

const router = Router();

router.post(
  "/verify-session",
  viewLimiter,
  validateRequest(PayValidation.verifySession),
  PayController.verifySession,
);
router.get("/:payToken", viewLimiter, validateRequest({ params: PayValidation.params }), PayController.getPayPage);
router.get("/:payToken/pdf", viewLimiter, validateRequest({ params: PayValidation.params }), PayController.getPayPdf);
router.post(
  "/:payToken/checkout",
  checkoutLimiter,
  validateRequest({ params: PayValidation.params }),
  PayController.startCheckout,
);

export const PayRoutes = router;
