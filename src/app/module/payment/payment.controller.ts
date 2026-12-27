import type { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import type { PaymentListQuery, RecordManualPaymentInput } from "./payment.interface";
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

const recordManualPayment = catchAsync(async (req: Request, res: Response) => {
  const header = req.get("idempotency-key");
  const idempotencyKey = header === undefined ? undefined : PaymentValidation.idempotencyKey.parse(header);
  const body = req.body as Pick<
    RecordManualPaymentInput,
    "amount" | "method" | "reference" | "note" | "paidAt"
  >;

  const outcome = await PaymentService.recordManualPayment({
    merchantId: req.tenant!.merchantId,
    actorUserId: req.user!.userId,
    invoiceId: String(req.params.id),
    amount: body.amount,
    method: body.method,
    reference: body.reference,
    note: body.note,
    paidAt: body.paidAt,
    idempotencyKey,
  });

  sendResponse(res, {
    statusCode: outcome.replayed ? httpStatus.OK : httpStatus.CREATED,
    success: true,
    message: outcome.replayed ? "Payment already recorded" : "Payment recorded successfully",
    data: outcome.result,
  });
});

export const PaymentController = {
  createPayLink,
  listPayments,
  recordManualPayment,
};
