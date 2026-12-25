import type { Request, Response } from "express";
import { AppError } from "../../shared/errors";
import type { InvoiceDeps } from "./invoice.interface";
import { InvoiceServices } from "./invoice.service";
import { getInvoicePdf } from "./invoice.utils";
import { InvoiceValidations } from "./invoice.validation";

// Express 5 forwards errors from async handlers to the error handler
export function createInvoiceControllers({ db, mailer, createPaymentSession }: InvoiceDeps) {
  const findOne = (req: Request) => InvoiceServices.getInvoice(db, req.auth!.merchantId, String(req.params.id));

  const getAllInvoices = async (req: Request, res: Response) => {
    const query = InvoiceValidations.listQuery.parse(req.query);
    const { rows, meta } = await InvoiceServices.listInvoices(db, req.auth!.merchantId, query);
    res.json({ success: true, data: rows.map(InvoiceServices.toDto), meta });
  };

  const getSingleInvoice = async (req: Request, res: Response) => {
    res.json({ success: true, data: InvoiceServices.toDto(await findOne(req)) });
  };

  const downloadInvoicePdf = async (req: Request, res: Response) => {
    const invoice = await findOne(req);
    const pdf = await getInvoicePdf(invoice);
    res.attachment(`${invoice.number.replace(/[^\w-]/g, "_")}.pdf`).type("application/pdf").send(pdf);
  };

  const sendInvoice = async (req: Request, res: Response) => {
    const data = await InvoiceServices.sendInvoiceEmail(db, mailer, req.auth!.merchantId, String(req.params.id));
    res.json({ success: true, data });
  };

  const voidInvoice = async (req: Request, res: Response) => {
    const { reason } = InvoiceValidations.voidBody.parse(req.body ?? {});
    const { merchantId, userId } = req.auth!;
    const invoice = await InvoiceServices.voidInvoice(db, merchantId, String(req.params.id), userId, reason);
    res.json({ success: true, data: InvoiceServices.toDto(invoice) });
  };

  const createPayLink = async (req: Request, res: Response) => {
    const invoice = await findOne(req);
    InvoiceServices.assertPayable(invoice);
    if (!createPaymentSession)
      throw new AppError(501, "GATEWAY_NOT_CONNECTED", "Payment gateway is not connected yet");
    res.json({ success: true, data: await createPaymentSession(invoice) });
  };

  return { getAllInvoices, getSingleInvoice, downloadInvoicePdf, sendInvoice, voidInvoice, createPayLink };
}
