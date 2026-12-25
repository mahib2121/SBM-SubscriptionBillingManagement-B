import Stripe from "stripe";
import { vi } from "vitest";
import type {
  CreatePaymentSessionInput,
  PaymentGatewayAdapter,
  RetrievedPaymentSession,
  VerifiedCheckoutSession,
  VerifiedWebhookEvent,
} from "../../src/app/module/gateway/gateway.interface";
import { toStripeMinorUnits } from "../../src/app/module/gateway/stripe-currency";
import { StripeGateway } from "../../src/app/module/gateway/stripe.gateway";

type FakeSession = RetrievedPaymentSession;

export class FakeStripeGateway implements PaymentGatewayAdapter {
  readonly name = "STRIPE" as const;
  readonly sessions = new Map<string, FakeSession>();
  readonly createdInputs: CreatePaymentSessionInput[] = [];
  private counter = 0;
  createFailure: Error | undefined;
  webhookEvent: VerifiedWebhookEvent | undefined;

  createPaymentSession = vi.fn(async (input: CreatePaymentSessionInput) => {
    if (this.createFailure) throw this.createFailure;
    this.counter += 1;
    const sessionId = `cs_test_fake_${this.counter}`;
    const session: FakeSession = {
      id: sessionId,
      status: "open",
      paymentStatus: "unpaid",
      amountTotal: toStripeMinorUnits(input.amount, input.currency),
      currency: input.currency.trim().toUpperCase(),
      paymentIntentId: null,
      metadata: {
        paymentId: input.paymentId,
        invoiceId: input.invoiceId,
        merchantId: input.merchantId,
      },
      url: `https://checkout.stripe.test/${sessionId}`,
    };
    this.createdInputs.push(input);
    this.sessions.set(sessionId, session);
    return { sessionId, redirectUrl: session.url! };
  });

  retrievePaymentSession = vi.fn(async (sessionId: string) => {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error("fake session not found");
    return { ...session, metadata: { ...session.metadata } };
  });

  verifyAndRetrieveWebhook = vi.fn(async () => {
    if (!this.webhookEvent) throw new Error("webhookEvent not configured on fake gateway");
    return this.webhookEvent;
  });
}

export const makeSignedStripeGateway = (webhookSecret: string) => {
  const real = new Stripe("sk_test_signature_only");
  const retrieve = vi.fn();
  const create = vi.fn();
  const client = {
    checkout: { sessions: { retrieve, create } },
    webhooks: real.webhooks,
  } as unknown as Stripe;
  const gateway = new StripeGateway(
    {
      secretKey: "sk_test_signature_only",
      webhookSecret,
      successUrl: "https://example.com/success?session_id={CHECKOUT_SESSION_ID}",
      cancelUrl: "https://example.com/cancel",
    },
    client,
  );
  return {
    gateway,
    retrieve,
    create,
    sign: (payload: string) => real.webhooks.generateTestHeaderString({ payload, secret: webhookSecret }),
  };
};

export const stripeWebhookSession = (overrides: Partial<VerifiedCheckoutSession> = {}): VerifiedCheckoutSession => ({
  id: "cs_test_1",
  status: "complete",
  paymentStatus: "paid",
  amountTotal: 287500,
  currency: "BDT",
  paymentIntentId: "pi_test_1",
  metadata: { paymentId: "pay_1", invoiceId: "inv_1", merchantId: "mer_1" },
  ...overrides,
});
