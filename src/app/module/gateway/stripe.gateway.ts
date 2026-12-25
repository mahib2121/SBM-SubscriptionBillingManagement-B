import Stripe from "stripe";
import { AppError } from "../../errors/AppError";
import type {
  CreatePaymentSessionInput,
  CreatedPaymentSession,
  PaymentGatewayAdapter,
  RetrievedPaymentSession,
  VerifiedCheckoutSession,
  VerifiedWebhookEvent,
  VerifyWebhookInput,
} from "./gateway.interface";
import { SUPPORTED_CHECKOUT_EVENTS } from "./gateway.interface";
import { normalizeCurrency, toStripeMinorUnits } from "./stripe-currency";

export interface StripeGatewayOptions {
  secretKey: string;
  webhookSecret: string;
  successUrl: string;
  cancelUrl: string;
}

const SUPPORTED = new Set<string>(SUPPORTED_CHECKOUT_EVENTS);

const metadataOf = (value: Stripe.Metadata | null | undefined): Record<string, string> =>
  Object.fromEntries(
    Object.entries(value ?? {}).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );

const normalizeSession = (session: Stripe.Checkout.Session): VerifiedCheckoutSession => {
  const paymentIntent = session.payment_intent;
  const paymentIntentId = typeof paymentIntent === "string" ? paymentIntent : paymentIntent?.id ?? null;
  const paymentStatus = session.payment_status as string;
  if (paymentStatus !== "paid" && paymentStatus !== "unpaid" && paymentStatus !== "no_payment_required") {
    throw new AppError(400, "Unexpected Stripe payment status", "INVALID_GATEWAY_RESPONSE");
  }
  return {
    id: session.id,
    status: session.status ?? null,
    paymentStatus,
    amountTotal: session.amount_total ?? null,
    currency: session.currency ? normalizeCurrency(session.currency) : null,
    paymentIntentId,
    metadata: metadataOf(session.metadata),
  };
};

/** Stripe SDK implementation. It creates hosted Checkout Sessions and verifies callbacks. */
export class StripeGateway implements PaymentGatewayAdapter {
  readonly name = "STRIPE" as const;
  private readonly stripe: Stripe;
  private readonly options: StripeGatewayOptions;

  constructor(options: StripeGatewayOptions, client?: Stripe) {
    this.options = options;
    this.stripe =
      client ??
      new Stripe(options.secretKey, {
        maxNetworkRetries: 2,
        timeout: 20_000,
      });
  }

  async createPaymentSession(input: CreatePaymentSessionInput): Promise<CreatedPaymentSession> {
    const amount = toStripeMinorUnits(input.amount, input.currency);
    const currency = normalizeCurrency(input.currency).toLowerCase();
    const metadata = {
      paymentId: input.paymentId,
      invoiceId: input.invoiceId,
      merchantId: input.merchantId,
    };

    const session = await this.stripe.checkout.sessions.create(
      {
        mode: "payment",
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency,
              unit_amount: amount,
              product_data: { name: `Invoice ${input.invoiceNumber}` },
            },
          },
        ],
        customer_email: input.customerEmail,
        client_reference_id: input.paymentId,
        metadata,
        payment_intent_data: { metadata },
        success_url: this.options.successUrl,
        cancel_url: this.options.cancelUrl,
      },
      { idempotencyKey: `sbm-checkout-${input.paymentId}` },
    );

    if (!session.id || !session.url) {
      throw new AppError(502, "Stripe did not return a Checkout URL", "PAYMENT_GATEWAY_ERROR");
    }
    return { sessionId: session.id, redirectUrl: session.url };
  }

  async retrievePaymentSession(sessionId: string): Promise<RetrievedPaymentSession> {
    const session = await this.stripe.checkout.sessions.retrieve(sessionId, {
      expand: ["payment_intent"],
    });
    return { ...normalizeSession(session), url: session.url ?? null };
  }

  async verifyAndRetrieveWebhook(input: VerifyWebhookInput): Promise<VerifiedWebhookEvent> {
    if (!input.signature) {
      throw new AppError(400, "Missing Stripe signature", "INVALID_WEBHOOK_SIGNATURE");
    }

    let event: Stripe.Event;
    try {
      event = this.stripe.webhooks.constructEvent(
        input.rawBody,
        input.signature,
        this.options.webhookSecret,
      );
    } catch {
      throw new AppError(400, "Invalid Stripe signature", "INVALID_WEBHOOK_SIGNATURE");
    }

    if (event.livemode) {
      throw new AppError(400, "Live Stripe events are not accepted", "LIVE_MODE_NOT_SUPPORTED");
    }

    const base: VerifiedWebhookEvent = {
      eventId: event.id,
      eventType: event.type,
      eventCreated: new Date(event.created * 1000),
      livemode: event.livemode,
      payload: event as unknown,
    };

    if (!SUPPORTED.has(event.type)) return base;

    // The event is signed, but its embedded object is not the source of truth for money.
    // Retrieve the session from Stripe before returning any payment facts.
    const embedded = event.data.object as Stripe.Checkout.Session;
    if (!embedded?.id) {
      throw new AppError(400, "Stripe event is missing a Checkout Session", "INVALID_GATEWAY_RESPONSE");
    }
    const session = await this.stripe.checkout.sessions.retrieve(embedded.id, {
      expand: ["payment_intent"],
    });
    return { ...base, session: normalizeSession(session) };
  }
}
