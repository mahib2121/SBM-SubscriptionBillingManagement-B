/** Provider-neutral gateway contracts. Stripe SDK types stay inside the adapter. */

export interface CreatePaymentSessionInput {
  paymentId: string;
  invoiceId: string;
  merchantId: string;
  invoiceNumber: string;
  amount: string;
  currency: string;
  customerEmail: string;
}

export interface CreatedPaymentSession {
  redirectUrl: string;
  sessionId: string;
}

export interface VerifiedCheckoutSession {
  id: string;
  status: string | null;
  paymentStatus: "paid" | "unpaid" | "no_payment_required";
  amountTotal: number | null;
  currency: string | null;
  paymentIntentId: string | null;
  metadata: Record<string, string>;
}

export interface RetrievedPaymentSession extends VerifiedCheckoutSession {
  url: string | null;
}

export interface VerifyWebhookInput {
  rawBody: Buffer;
  signature: string | undefined;
}

export interface VerifiedWebhookEvent {
  eventId: string;
  eventType: string;
  eventCreated: Date;
  livemode: boolean;
  payload: unknown;
  /** Present only for supported Checkout Session events. */
  session?: VerifiedCheckoutSession;
}

export interface PaymentGatewayAdapter {
  readonly name: "STRIPE";
  createPaymentSession(input: CreatePaymentSessionInput): Promise<CreatedPaymentSession>;
  retrievePaymentSession(sessionId: string): Promise<RetrievedPaymentSession>;
  verifyAndRetrieveWebhook(input: VerifyWebhookInput): Promise<VerifiedWebhookEvent>;
}

export const SUPPORTED_CHECKOUT_EVENTS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
] as const;
