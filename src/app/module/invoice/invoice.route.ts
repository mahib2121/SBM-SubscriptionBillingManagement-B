import { Router } from "express";
import { requireRole } from "../../shared/auth";
import { createInvoiceControllers } from "./invoice.controller";
import type { InvoiceDeps } from "./invoice.interface";

export function invoiceRoutes(deps: InvoiceDeps) {
  const router = Router();
  const controller = createInvoiceControllers(deps);
  const read = requireRole("OWNER", "ADMIN", "FINANCE", "VIEWER");
  const manage = requireRole("OWNER", "ADMIN", "FINANCE");
  const voiders = requireRole("OWNER", "FINANCE");

  router.get("/", read, controller.getAllInvoices);
  router.get("/:id", read, controller.getSingleInvoice);
  router.get("/:id/pdf", read, controller.downloadInvoicePdf);
  router.post("/:id/send", manage, controller.sendInvoice);
  router.post("/:id/void", voiders, controller.voidInvoice);
  router.post("/:id/pay-link", manage, controller.createPayLink);

  return router;
}
