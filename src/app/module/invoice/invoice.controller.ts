import { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { InvoiceService } from "./invoice.service";

// validateRequest has already checked params.id is a string.
const getId = (req: Request): string => req.params.id as string;

const list = catchAsync(async (req: Request, res: Response) => {
  const result = await InvoiceService.list(req.tenant!.merchantId, req.query);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Invoices retrieved successfully",
    data: result.data,
    meta: result.meta,
  });
});

const get = catchAsync(async (req: Request, res: Response) => {
  const result = await InvoiceService.get(req.tenant!.merchantId, getId(req));

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Invoice retrieved successfully",
    data: result,
  });
});

// A file, not JSON, so it does not go through sendResponse.
const pdf = catchAsync(async (req: Request, res: Response) => {
  const result = await InvoiceService.getPdf(req.tenant!.merchantId, getId(req));

  res
    .status(httpStatus.OK)
    .type("application/pdf")
    .attachment(result.filename)
    .set("Cache-Control", "private, no-store")
    .send(result.content);
});

const send = catchAsync(async (req: Request, res: Response) => {
  const result = await InvoiceService.send(req.tenant!.merchantId, getId(req));

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Invoice sent successfully",
    data: result,
  });
});

const voidInvoice = catchAsync(async (req: Request, res: Response) => {
  const result = await InvoiceService.void(
    req.tenant!.merchantId,
    req.user!.userId,
    getId(req),
    req.body.reason,
  );

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Invoice voided successfully",
    data: result,
  });
});

export const InvoiceController = {
  list,
  get,
  pdf,
  send,
  void: voidInvoice,
};