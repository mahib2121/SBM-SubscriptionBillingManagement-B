import type { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { PayService } from "./pay.service";

const getPayPage = catchAsync(async (req: Request, res: Response) => {
  const data = await PayService.getPayPage(String(req.params.payToken));
  sendResponse(res, { statusCode: httpStatus.OK, success: true, message: "Invoice retrieved", data });
});

const startCheckout = catchAsync(async (req: Request, res: Response) => {
  const data = await PayService.startCheckout(String(req.params.payToken));
  sendResponse(res, { statusCode: httpStatus.OK, success: true, message: "Checkout started", data });
});

const getPayPdf = catchAsync(async (req: Request, res: Response) => {
  const { filename, content } = await PayService.getPayPdf(String(req.params.payToken));
  res
    .status(httpStatus.OK)
    .set({
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    })
    .send(content);
});

const verifySession = catchAsync(async (req: Request, res: Response) => {
  const data = await PayService.verifyCheckoutSession(String(req.body.sessionId));
  sendResponse(res, { statusCode: httpStatus.OK, success: true, message: "Payment session verified", data });
});

export const PayController = { getPayPage, getPayPdf, startCheckout, verifySession };
