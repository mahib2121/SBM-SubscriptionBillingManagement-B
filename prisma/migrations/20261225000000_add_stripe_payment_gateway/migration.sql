-- Payment-only migration: add Stripe as a gateway and ensure a Checkout Session
-- can belong to at most one Payment. Null session IDs remain allowed.
ALTER TYPE "PaymentGateway" ADD VALUE 'STRIPE';

CREATE UNIQUE INDEX "payments_gateway_gatewaySessionId_key"
ON "payments"("gateway", "gatewaySessionId");
