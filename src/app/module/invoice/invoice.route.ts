// import { Router } from "express";
// import { requireRole } from "../../shared/auth";
// import { createInvoiceControllers } from "./invoice.controller";
// import type { InvoiceDeps } from "./invoice.interface";

// export function invoiceRoutes(deps: InvoiceDeps) {
//   const router = Router();
//   const controller = createInvoiceControllers(deps);
//   const read = requireRole("OWNER", "ADMIN", "FINANCE", "VIEWER");
//   const manage = requireRole("OWNER", "ADMIN", "FINANCE");
//   const voiders = requireRole("OWNER", "FINANCE");

//   router.get("/", read, controller.getAllInvoices);
//   router.get("/:id", read, controller.getSingleInvoice);
//   router.get("/:id/pdf", read, controller.downloadInvoicePdf);
//   router.post("/:id/send", manage, controller.sendInvoice);
//   router.post("/:id/void", voiders, controller.voidInvoice);
//   router.post("/:id/pay-link", manage, controller.createPayLink);

//   return router;
// }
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
