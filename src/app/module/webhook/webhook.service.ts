import { Prisma } from "../../../generated/prisma/client";
import { AppError } from "../../errors/AppError";
import { getNow } from "../../utils/clock";
import { prisma } from "../../lib/prisma";
import { getStripeGateway } from "../gateway/gateway.service";
import { deliverPaymentReceipt } from "../payment/payment.receipt";
import { PAYMENT_TX_OPTIONS } from "../payment/payment.settlement";
import { settleVerifiedStripeEvent } from "../payment/payment.event";
import type { WebhookAck } from "./webhook.interface";

class DuplicateWebhookEvent extends Error {}

const isUniqueError = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

async function handleStripeWebhook(rawBody: Buffer, signature: string | undefined): Promise<WebhookAck> {
  const gateway = getStripeGateway();
  let event;
  try {
    event = await gateway.verifyAndRetrieveWebhook({ rawBody, signature });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(502, "Could not verify the payment with Stripe", "PAYMENT_GATEWAY_ERROR");
  }

  if (!event.session) return { received: true, ignored: true };

  let outcome;
  try {
    outcome = await prisma.$transaction(async (tx) => {
      try {
        await tx.webhookEvent.create({
          data: {
            gateway: "STRIPE",
            eventId: event.eventId,
            payload: event.payload as Prisma.InputJsonValue,
            merchantId: null,
          },
        });
      } catch (error) {
        if (isUniqueError(error)) throw new DuplicateWebhookEvent();
        throw error;
      }

      const settled = await settleVerifiedStripeEvent(tx, event);
      const processedAt = settled.merchantId
        ? await getNow(settled.merchantId, tx)
        : event.eventCreated;
      await tx.webhookEvent.update({
        where: { gateway_eventId: { gateway: "STRIPE", eventId: event.eventId } },
        data: {
          merchantId: settled.merchantId,
          error: settled.error,
          processedAt,
        },
      });
      return settled;
    }, PAYMENT_TX_OPTIONS);
  } catch (error) {
    if (error instanceof DuplicateWebhookEvent) return { received: true, duplicate: true };
    // Never let an unexpected integrity/transaction error look like a permanent 4xx.
    // Stripe retries 5xx, and the transaction has already rolled back completely.
    throw new AppError(500, "Webhook processing failed", "WEBHOOK_PROCESSING_FAILED");
  }

  if (outcome.receipt) {
    // Await post-commit delivery so serverless functions (Vercel) do not freeze before SMTP completes.
    // deliverPaymentReceipt catches all its own errors and never throws.
    await deliverPaymentReceipt(outcome.receipt);
  }
  return { received: true };
}

export const WebhookService = {
  handleStripeWebhook,
};
