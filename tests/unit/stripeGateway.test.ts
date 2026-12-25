import Stripe from "stripe";
import { describe, expect, it, vi } from "vitest";
import { StripeGateway } from "../../src/app/module/gateway/stripe.gateway";

const options = {
  secretKey: "sk_test_dummy",
  webhookSecret: "whsec_dummy",
  successUrl: "https://example.com/success?session_id={CHECKOUT_SESSION_ID}",
  cancelUrl: "https://example.com/cancel",
};

const session = (overrides: Record<string, unknown> = {}) =>
  ({
    id: "cs_test_123",
    url: "https://checkout.stripe.com/c/pay/cs_test_123",
    status: "open",
    payment_status: "unpaid",
    amount_total: 287500,
    currency: "bdt",
    payment_intent: null,
    metadata: { paymentId: "pay_1", invoiceId: "inv_1", merchantId: "mer_1" },
    ...overrides,
  }) as unknown as Stripe.Checkout.Session;

const event = (type: string, livemode = false) =>
  ({
    id: "evt_1",
    type,
    livemode,
    created: 1_800_000_000,
    data: { object: { id: "cs_test_123" } },
  }) as unknown as Stripe.Event;

const fakeClient = () => {
  const create = vi.fn();
  const retrieve = vi.fn();
  const constructEvent = vi.fn();
  const client = {
    checkout: { sessions: { create, retrieve } },
    webhooks: { constructEvent },
  };
  return { client: client as unknown as Stripe, create, retrieve, constructEvent };
};

describe("StripeGateway", () => {
  it("creates a hosted Checkout Session from server-side payment data", async () => {
    const fake = fakeClient();
    fake.create.mockResolvedValue(session());
    const gateway = new StripeGateway(options, fake.client);

    const result = await gateway.createPaymentSession({
      paymentId: "pay_1",
      invoiceId: "inv_1",
      merchantId: "mer_1",
      invoiceNumber: "INV-1",
      amount: "2875.00",
      currency: "BDT",
      customerEmail: "customer@example.com",
    });

    expect(result).toEqual({
      sessionId: "cs_test_123",
      redirectUrl: "https://checkout.stripe.com/c/pay/cs_test_123",
    });
    expect(fake.create).toHaveBeenCalledTimes(1);
    const [params, requestOptions] = fake.create.mock.calls[0];
    expect(params).toMatchObject({
      mode: "payment",
      customer_email: "customer@example.com",
      client_reference_id: "pay_1",
      metadata: { paymentId: "pay_1", invoiceId: "inv_1", merchantId: "mer_1" },
      payment_intent_data: { metadata: { paymentId: "pay_1", invoiceId: "inv_1", merchantId: "mer_1" } },
      line_items: [{ quantity: 1, price_data: { currency: "bdt", unit_amount: 287500 } }],
    });
    expect(requestOptions).toEqual({ idempotencyKey: "sbm-checkout-pay_1" });
  });

  it("retrieves the signed session from Stripe instead of trusting the event object", async () => {
    const fake = fakeClient();
    fake.constructEvent.mockReturnValue(event("checkout.session.completed"));
    fake.retrieve.mockResolvedValue(
      session({ status: "complete", payment_status: "paid", payment_intent: "pi_test_1" }),
    );
    const gateway = new StripeGateway(options, fake.client);
    const raw = Buffer.from('{"id":"evt_1"}');

    const result = await gateway.verifyAndRetrieveWebhook({ rawBody: raw, signature: "sig_test" });

    expect(fake.constructEvent).toHaveBeenCalledWith(raw, "sig_test", "whsec_dummy");
    expect(fake.retrieve).toHaveBeenCalledWith("cs_test_123", { expand: ["payment_intent"] });
    expect(result.session).toMatchObject({
      id: "cs_test_123",
      paymentStatus: "paid",
      amountTotal: 287500,
      currency: "BDT",
      paymentIntentId: "pi_test_1",
    });
  });

  it("acknowledges unsupported signed events without retrieving a session", async () => {
    const fake = fakeClient();
    fake.constructEvent.mockReturnValue(event("invoice.created"));
    const gateway = new StripeGateway(options, fake.client);

    const result = await gateway.verifyAndRetrieveWebhook({
      rawBody: Buffer.from("{}"),
      signature: "sig",
    });

    expect(result.session).toBeUndefined();
    expect(fake.retrieve).not.toHaveBeenCalled();
  });

  it("rejects missing/invalid signatures and live events", async () => {
    const fake = fakeClient();
    fake.constructEvent.mockImplementation(() => {
      throw new Error("bad signature");
    });
    const gateway = new StripeGateway(options, fake.client);
    await expect(
      gateway.verifyAndRetrieveWebhook({ rawBody: Buffer.from("{}"), signature: undefined }),
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_WEBHOOK_SIGNATURE" });
    await expect(
      gateway.verifyAndRetrieveWebhook({ rawBody: Buffer.from("{}"), signature: "sig" }),
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_WEBHOOK_SIGNATURE" });

    fake.constructEvent.mockReturnValue(event("checkout.session.completed", true));
    await expect(
      gateway.verifyAndRetrieveWebhook({ rawBody: Buffer.from("{}"), signature: "sig" }),
    ).rejects.toMatchObject({ statusCode: 400, code: "LIVE_MODE_NOT_SUPPORTED" });
  });

  it("normalizes async success and failure states without settling early", async () => {
    const fake = fakeClient();
    fake.constructEvent.mockReturnValue(event("checkout.session.completed"));
    fake.retrieve.mockResolvedValue(session({ status: "complete", payment_status: "unpaid" }));
    const gateway = new StripeGateway(options, fake.client);

    const unpaid = await gateway.verifyAndRetrieveWebhook({ rawBody: Buffer.from("{}"), signature: "sig" });
    expect(unpaid.session?.paymentStatus).toBe("unpaid");

    fake.constructEvent.mockReturnValue(event("checkout.session.async_payment_failed"));
    fake.retrieve.mockResolvedValue(session({ status: "complete", payment_status: "unpaid" }));
    const failed = await gateway.verifyAndRetrieveWebhook({ rawBody: Buffer.from("{}"), signature: "sig" });
    expect(failed.session?.paymentStatus).toBe("unpaid");
  });

  it("retrieves an existing session URL for a reusable pay link", async () => {
    const fake = fakeClient();
    fake.retrieve.mockResolvedValue(session());
    const gateway = new StripeGateway(options, fake.client);

    const result = await gateway.retrievePaymentSession("cs_test_123");
    expect(result).toMatchObject({ id: "cs_test_123", url: "https://checkout.stripe.com/c/pay/cs_test_123", status: "open" });
  });

  it("rejects a session without a Checkout URL", async () => {
    const fake = fakeClient();
    fake.create.mockResolvedValue(session({ url: null }));
    const gateway = new StripeGateway(options, fake.client);
    await expect(
      gateway.createPaymentSession({
        paymentId: "p",
        invoiceId: "i",
        merchantId: "m",
        invoiceNumber: "INV",
        amount: "1.00",
        currency: "BDT",
        customerEmail: "a@b.com",
      }),
    ).rejects.toMatchObject({ statusCode: 502 });
  });
});
