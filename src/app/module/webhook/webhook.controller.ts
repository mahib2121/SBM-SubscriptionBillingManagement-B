import type { Request, Response } from "express";
import { AppError } from "../../errors/AppError";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { WebhookService } from "./webhook.service";

const handleStripe = catchAsync(async (req: Request, res: Response) => {
  if (!Buffer.isBuffer(req.body)) {
    throw new AppError(400, "Stripe webhook requires the raw request body", "RAW_BODY_REQUIRED");
  }
  const ack = await WebhookService.handleStripeWebhook(req.body, req.get("stripe-signature"));
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Webhook received",
    data: ack,
  });
});

export const WebhookController = {
  handleStripe,
};
