import type { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import type { PaymentListQuery } from "./payment.interface";
import { PaymentService } from "./payment.service";
import { PaymentValidation } from "./payment.validation";

const createPayLink = catchAsync(async (req: Request, res: Response) => {
  const header = req.get("idempotency-key");
  const idempotencyKey = header === undefined ? undefined : PaymentValidation.idempotencyKey.parse(header);
  const result = await PaymentService.createPayLink({
    merchantId: req.tenant!.merchantId,
    invoiceId: String(req.params.id),
    idempotencyKey,
  });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Payment link created",
    data: result,
  });
});

const listPayments = catchAsync(async (req: Request, res: Response) => {
  const result = await PaymentService.listPayments(
    req.tenant!.merchantId,
    req.query as unknown as PaymentListQuery,
  );

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Payments retrieved successfully",
    data: result.rows,
    meta: result.meta,
  });
});

export const PaymentController = {
  createPayLink,
  listPayments,
};
