import { describe, expect, it } from "vitest";
import { parseStripeConfig } from "../../src/app/config";

const valid = {
  STRIPE_MODE: "test",
  STRIPE_SECRET_KEY: "sk_test_123",
  STRIPE_WEBHOOK_SECRET: "whsec_123",
  STRIPE_SUCCESS_URL: "http://localhost:3000/success?session_id={CHECKOUT_SESSION_ID}",
  STRIPE_CANCEL_URL: "http://localhost:3000/cancel",
};

describe("Stripe configuration", () => {
  it("disables Stripe when the whole group is absent", () => {
    expect(parseStripeConfig({})).toEqual({ enabled: false });
  });

  it("rejects a partially configured group", () => {
    expect(() => parseStripeConfig({ STRIPE_MODE: "test", STRIPE_SECRET_KEY: "sk_test_123" })).toThrow(/Incomplete/);
  });

  it("rejects live mode and live keys", () => {
    expect(() => parseStripeConfig({ ...valid, STRIPE_MODE: "live" })).toThrow(/must be test/);
    expect(() => parseStripeConfig({ ...valid, STRIPE_SECRET_KEY: "sk_live_123" })).toThrow(/test-mode key/);
    expect(() => parseStripeConfig({ ...valid, STRIPE_SECRET_KEY: "rk_live_123" })).toThrow(/test-mode key/);
  });

  it("accepts a complete test configuration including a restricted test key", () => {
    const config = parseStripeConfig(valid);
    expect(config.enabled).toBe(true);
    expect(config.secretKey).toBe("sk_test_123");
    expect(parseStripeConfig({ ...valid, STRIPE_SECRET_KEY: "rk_test_123" }).enabled).toBe(true);
  });

  it("requires HTTPS outside localhost when running in production", () => {
    expect(() => parseStripeConfig({ ...valid, NODE_ENV: "production" })).toThrow(/HTTPS/);
    const prod = parseStripeConfig({
      ...valid,
      NODE_ENV: "production",
      STRIPE_SUCCESS_URL: "https://app.example.com/success?session_id={CHECKOUT_SESSION_ID}",
      STRIPE_CANCEL_URL: "https://app.example.com/cancel",
    });
    expect(prod.enabled).toBe(true);
  });
});
