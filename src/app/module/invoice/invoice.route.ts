import { Router } from "express";
import { auth } from "../../middleware/checkAuth";
import { checkTenant } from "../../middleware/checkTenant";
import { checkRole } from "../../middleware/checkRole";
import { validateRequest } from "../../middleware/validateRequest";
import { InvoiceController } from "./invoice.controller";
import { InvoiceValidation } from "./invoice.validation";

const router = Router();
router.use(auth(), checkTenant);
router.get(
  "/",
  validateRequest({ query: InvoiceValidation.list }),
  InvoiceController.list,
);
router.get(
  "/:id",
  validateRequest({ params: InvoiceValidation.id }),
  InvoiceController.get,
);
router.get(
  "/:id/pdf",
  validateRequest({ params: InvoiceValidation.id }),
  InvoiceController.pdf,
);
router.post(
  "/:id/send",
  checkRole("OWNER", "ADMIN"),
  validateRequest({ params: InvoiceValidation.id }),
  InvoiceController.send,
);
router.post(
  "/:id/void",
  checkRole("OWNER", "ADMIN"),
  validateRequest({ params: InvoiceValidation.id, body: InvoiceValidation.void }),
  InvoiceController.void,
);
export const InvoiceRoutes = router;
