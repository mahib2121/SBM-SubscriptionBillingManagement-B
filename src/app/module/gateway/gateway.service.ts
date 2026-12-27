import config from "../../config";
import { AppError } from "../../errors/AppError";
import type { PaymentGatewayAdapter } from "./gateway.interface";
import { StripeGateway } from "./stripe.gateway";

let stripeAdapter: PaymentGatewayAdapter | undefined;

/** Returns the configured gateway adapter. Stripe is optional so non-Stripe features still boot. */
export const getStripeGateway = (): PaymentGatewayAdapter => {
  // Tests inject a fake before any Stripe configuration is needed.
  if (stripeAdapter) return stripeAdapter;
  if (!config.stripe.enabled) {
    throw new AppError(503, "Stripe payments are not configured", "PAYMENT_GATEWAY_UNAVAILABLE");
  }
  if (!stripeAdapter) {
    stripeAdapter = new StripeGateway({
      secretKey: config.stripe.secretKey!,
      webhookSecret: config.stripe.webhookSecret!,
      successUrl: config.stripe.successUrl!,
      cancelUrl: config.stripe.cancelUrl!,
    });
  }
  return stripeAdapter;
};

/** Whether online checkout (Stripe) is currently configured or mocked in tests. */
export const isOnlineGatewayConfigured = (): boolean => Boolean(stripeAdapter || config.stripe.enabled);

/** Test seam for isolated unit/integration tests. Never called by production code. */
export const setStripeGatewayForTests = (adapter: PaymentGatewayAdapter | undefined): void => {
  stripeAdapter = adapter;
};

// Kept for the existing, currently unregistered gateway controller scaffold.
export const GatewayService = {};
