import type { Request, Response } from "express";
import { AppError } from "../../errors/AppError";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { WebhookService } from "./webhook.service";

const extractRawBody = (req: Request): Buffer | null => {
  if (Buffer.isBuffer(req.body)) return req.body;
  const withRaw = req as Request & { rawBody?: unknown };
  if (Buffer.isBuffer(withRaw.rawBody)) return withRaw.rawBody;
  if (typeof req.body === "string" && req.body.length > 0) return Buffer.from(req.body, "utf8");
  return null;
};

const handleStripe = catchAsync(async (req: Request, res: Response) => {
  const rawBody = extractRawBody(req);
  if (!rawBody) {
    throw new AppError(400, "Stripe webhook requires the raw request body", "RAW_BODY_REQUIRED");
  }
  const ack = await WebhookService.handleStripeWebhook(rawBody, req.get("stripe-signature"));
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
