import { Prisma } from "../../src/generated/prisma/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import app from "../../src/app";
import { prisma } from "../../src/app/lib/prisma";
import { setStripeGatewayForTests } from "../../src/app/module/gateway/gateway.service";
import { startServer } from "../helpers/httpServer";
import { apiCall, cleanupWorlds, createPaymentWorld, addInvoice, type PaymentWorld } from "../helpers/paymentFixtures";
import { FakeStripeGateway } from "../helpers/fakeStripeGateway";

let server: Awaited<ReturnType<typeof startServer>>;
let world: PaymentWorld;
let fake: FakeStripeGateway;

beforeAll(async () => {
  server = await startServer(app);
});
afterAll(async () => {
  await server.close();
  await prisma.$disconnect();
});
beforeEach(async () => {
  world = await createPaymentWorld();
  fake = new FakeStripeGateway();
  setStripeGatewayForTests(fake);
});
afterEach(async () => {
  setStripeGatewayForTests(undefined);
  await cleanupWorlds(world);
});

const payLink = (token = world.ownerToken, invoiceId = world.invoiceId, headers: Record<string, string> = {}, body?: unknown) =>
  apiCall(server.baseUrl, "POST", `/invoices/${invoiceId}/pay-link`, token, world.merchantId, body, headers);

describe("Stripe pay-link API", () => {
  it("creates a PENDING payment and returns a hosted URL using DB amount and currency", async () => {
    const res = await payLink(world.adminToken, world.invoiceId, {}, { amount: 1, currency: "USD" });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      payment: { status: "PENDING" },
      checkout: { sessionId: "cs_test_fake_1", redirectUrl: "https://checkout.stripe.test/cs_test_fake_1" },
    });
    expect(fake.createdInputs[0]).toMatchObject({ amount: "2875.00", currency: "BDT", invoiceId: world.invoiceId });
    const payment = await prisma.payment.findFirstOrThrow({ where: { invoiceId: world.invoiceId } });
    expect(payment).toMatchObject({ gateway: "STRIPE", status: "PENDING", gatewaySessionId: "cs_test_fake_1" });
    expect(payment.amount.toFixed(2)).toBe("2875.00");
    expect(await prisma.activityLog.count({ where: { entityId: payment.id, action: "payment.create" } })).toBe(1);
  });

  it("requires authentication and tenant membership", async () => {
    const unauth = await apiCall(server.baseUrl, "POST", `/invoices/${world.invoiceId}/pay-link`, undefined, world.merchantId);
    expect(unauth.status).toBe(401);

    const other = await createPaymentWorld();
    try {
      const forbidden = await apiCall(
        server.baseUrl,
        "POST",
        `/invoices/${world.invoiceId}/pay-link`,
        other.ownerToken,
        world.merchantId,
      );
      expect(forbidden.status).toBe(403);
      const crossInvoice = await payLink(other.ownerToken, world.invoiceId);
      expect(crossInvoice.status).toBe(403);
    } finally {
      await cleanupWorlds(other);
    }
  });

  it("hides another merchant's invoice and returns 404 for a missing one", async () => {
    const other = await createPaymentWorld();
    try {
      const cross = await payLink(world.ownerToken, other.invoiceId);
      expect(cross.status).toBe(404);
    } finally {
      await cleanupWorlds(other);
    }
    expect((await payLink(world.ownerToken, "missing-invoice-id")).status).toBe(404);
  });

  it("rejects paid, void, zero-balance and non-open invoices without contacting Stripe", async () => {
    for (const status of ["PAID", "VOID", "DRAFT"] as const) {
      await prisma.invoice.update({ where: { id: world.invoiceId }, data: { status } });
      expect((await payLink()).status).toBe(409);
    }
    await prisma.invoice.update({
      where: { id: world.invoiceId },
      data: { status: "OPEN", total: new Prisma.Decimal("10.00"), amountPaid: new Prisma.Decimal("10.00") },
    });
    expect((await payLink()).status).toBe(409);
    expect(fake.createPaymentSession).not.toHaveBeenCalled();
  });

  it("fails closed for an unsupported currency and creates no payment", async () => {
    await prisma.invoice.update({ where: { id: world.invoiceId }, data: { currency: "XYZ" } });
    const res = await payLink();
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("UNSUPPORTED_CURRENCY");
    expect(await prisma.payment.count({ where: { invoiceId: world.invoiceId } })).toBe(0);
  });

  it("replays the same idempotency key and reuses the one active Checkout Session", async () => {
    const first = await payLink(world.ownerToken, world.invoiceId, { "idempotency-key": "checkout-key-1" });
    const second = await payLink(world.ownerToken, world.invoiceId, { "idempotency-key": "checkout-key-1" });
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body.data.payment.id).toBe(first.body.data.payment.id);
    expect(second.body.data.checkout.sessionId).toBe(first.body.data.checkout.sessionId);
    expect(fake.createPaymentSession).toHaveBeenCalledTimes(1);
    expect(await prisma.payment.count({ where: { invoiceId: world.invoiceId } })).toBe(1);
  });

  it("reuses an active pending attempt even when the second request uses another key", async () => {
    const first = await payLink(world.ownerToken, world.invoiceId, { "idempotency-key": "checkout-key-a" });
    const second = await payLink(world.ownerToken, world.invoiceId, { "idempotency-key": "checkout-key-b" });
    expect(second.body.data.payment.id).toBe(first.body.data.payment.id);
    expect(await prisma.payment.count({ where: { invoiceId: world.invoiceId } })).toBe(1);
  });

  it("rejects reusing an idempotency key for a different invoice", async () => {
    const second = await addInvoice(world, "2", { periodOffsetDays: 70 });
    const first = await payLink(world.ownerToken, world.invoiceId, { "idempotency-key": "shared-key" });
    expect(first.status).toBe(200);
    const conflict = await payLink(world.ownerToken, second.id, { "idempotency-key": "shared-key" });
    expect(conflict.status).toBe(409);
    expect(conflict.body.code).toBe("IDEMPOTENCY_KEY_CONFLICT");
  });

  it("replaces an expired session with a new attempt when no key is owned", async () => {
    const first = await payLink();
    expect(first.status).toBe(200);
    const sessionId = first.body.data.checkout.sessionId;
    fake.sessions.get(sessionId)!.status = "expired";

    const second = await payLink();
    expect(second.status).toBe(200);
    expect(second.body.data.payment.id).not.toBe(first.body.data.payment.id);
    expect(fake.createPaymentSession).toHaveBeenCalledTimes(2);
    const payments = await prisma.payment.findMany({ where: { invoiceId: world.invoiceId }, orderBy: { createdAt: "asc" } });
    expect(payments.map((p) => p.status)).toEqual(["FAILED", "PENDING"]);
  });

  it("requires a new key after a keyed session expires", async () => {
    const first = await payLink(world.ownerToken, world.invoiceId, { "idempotency-key": "expiring-key" });
    fake.sessions.get(first.body.data.checkout.sessionId)!.status = "expired";
    const replay = await payLink(world.ownerToken, world.invoiceId, { "idempotency-key": "expiring-key" });
    expect(replay.status).toBe(409);
    expect(replay.body.code).toBe("CHECKOUT_SESSION_EXPIRED");
  });

  it("returns 502 for a gateway failure without losing the pending attempt", async () => {
    fake.createFailure = new Error("gateway down");
    const res = await payLink();
    expect(res.status).toBe(502);
    expect(res.body.code).toBe("PAYMENT_GATEWAY_ERROR");
    const payment = await prisma.payment.findFirstOrThrow({ where: { invoiceId: world.invoiceId } });
    expect(payment.status).toBe("PENDING");
    expect(payment.gatewaySessionId).toBeNull();
  });

  it("retires a stale pending session when the invoice balance changes", async () => {
    const first = await payLink(world.ownerToken, world.invoiceId, { "idempotency-key": "stale-key" });
    expect(first.status).toBe(200);
    await prisma.invoice.update({
      where: { id: world.invoiceId },
      data: { status: "PARTIALLY_PAID", amountPaid: new Prisma.Decimal("1000.00") },
    });

    const replay = await payLink(world.ownerToken, world.invoiceId, { "idempotency-key": "stale-key" });
    expect(replay.status).toBe(409);
    expect(replay.body.code).toBe("INVOICE_BALANCE_CHANGED");

    const fresh = await payLink(world.ownerToken, world.invoiceId, { "idempotency-key": "fresh-key" });
    expect(fresh.status).toBe(200);
    expect(fresh.body.data.payment.id).not.toBe(first.body.data.payment.id);
    expect(fake.createdInputs[1]).toMatchObject({ amount: "1875.00", currency: "BDT" });

    const oldPayment = await prisma.payment.findUniqueOrThrow({ where: { id: first.body.data.payment.id } });
    expect(oldPayment.status).toBe("FAILED");
    expect(oldPayment.failureReason).toBe("INVOICE_BALANCE_CHANGED");
  });

  it("rejects malformed idempotency headers with 400", async () => {
    const res = await payLink(world.ownerToken, world.invoiceId, { "idempotency-key": "   " });
    expect(res.status).toBe(400);
    expect(fake.createPaymentSession).not.toHaveBeenCalled();
  });
});
