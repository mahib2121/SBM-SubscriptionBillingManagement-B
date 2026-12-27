import { Router } from "express";
import { auth } from "../../middleware/checkAuth";
import { checkRole } from "../../middleware/checkRole";
import { checkTenant } from "../../middleware/checkTenant";
import { validateRequest } from "../../middleware/validateRequest";
import { PaymentController } from "./payment.controller";
import { PaymentValidation } from "./payment.validation";

const router = Router();

router.get(
  "/payments",
  auth(),
  checkTenant,
  checkRole("OWNER", "ADMIN"),
  validateRequest({ query: PaymentValidation.listQuery }),
  PaymentController.listPayments,
);

router.post(
  "/invoices/:id/pay-link",
  auth(),
  checkTenant,
  checkRole("OWNER", "ADMIN"),
  validateRequest({ params: PaymentValidation.payLinkParams }),
  PaymentController.createPayLink,
);

router.post(
  "/invoices/:id/payments",
  auth(),
  checkTenant,
  checkRole("OWNER", "ADMIN"),
  validateRequest({ params: PaymentValidation.payLinkParams, body: PaymentValidation.recordManual }),
  PaymentController.recordManualPayment,
);

export const PaymentRoutes = router;
