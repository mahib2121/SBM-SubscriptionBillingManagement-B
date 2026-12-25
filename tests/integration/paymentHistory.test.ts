import { Prisma } from "../../src/generated/prisma/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import app from "../../src/app";
import { prisma } from "../../src/app/lib/prisma";
import { startServer } from "../helpers/httpServer";
import { apiCall, cleanupWorlds, createPaymentWorld, type PaymentWorld } from "../helpers/paymentFixtures";
import { FakeStripeGateway } from "../helpers/fakeStripeGateway";
import { setStripeGatewayForTests } from "../../src/app/module/gateway/gateway.service";

let server: Awaited<ReturnType<typeof startServer>>;
let world: PaymentWorld;
let other: PaymentWorld;

beforeAll(async () => {
  server = await startServer(app);
});
afterAll(async () => {
  await server.close();
  await prisma.$disconnect();
});
beforeEach(async () => {
  world = await createPaymentWorld();
  other = await createPaymentWorld();
  setStripeGatewayForTests(new FakeStripeGateway());
});
afterEach(async () => {
  setStripeGatewayForTests(undefined);
  await cleanupWorlds(world, other);
});

const makePayment = (merchantId: string, invoiceId: string, data: Partial<Prisma.PaymentUncheckedCreateInput> = {}) =>
  prisma.payment.create({
    data: {
      merchantId,
      invoiceId,
      amount: new Prisma.Decimal("100.00"),
      currency: "BDT",
      gateway: "MANUAL",
      status: "PENDING",
      ...data,
    },
  });

describe("Stripe payment history", () => {
  it("lists only the authenticated merchant's payments with formatted money", async () => {
    await makePayment(world.merchantId, world.invoiceId, {
      gateway: "STRIPE",
      status: "SUCCEEDED",
      amount: new Prisma.Decimal("2875.00"),
      gatewaySessionId: "cs_test_history_1",
      gatewayTxnId: "pi_test_history_1",
    });
    await makePayment(other.merchantId, other.invoiceId, { gateway: "STRIPE", gatewaySessionId: "cs_test_other" });

    const res = await apiCall(server.baseUrl, "GET", "/payments", world.ownerToken, world.merchantId);
    expect(res.status).toBe(200);
    expect(res.body.meta).toMatchObject({ page: 1, limit: 20, total: 1 });
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({
      amount: "2875.00",
      currency: "BDT",
      gateway: "STRIPE",
      status: "SUCCEEDED",
      gatewaySessionId: "cs_test_history_1",
    });
  });

  it("paginates and filters by status, gateway, search and tenant-owned invoice", async () => {
    await makePayment(world.merchantId, world.invoiceId, {
      status: "SUCCEEDED",
      gateway: "STRIPE",
      gatewaySessionId: "cs_test_filter_1",
      reference: "stripe-ref",
      createdAt: new Date("2026-12-01T10:00:00.000Z"),
    });
    await makePayment(world.merchantId, world.invoiceId, {
      status: "FAILED",
      gateway: "MANUAL",
      reference: "bank-123",
      createdAt: new Date("2026-12-02T10:00:00.000Z"),
    });
    await makePayment(world.merchantId, world.invoiceId, {
      status: "SUCCEEDED",
      gateway: "STRIPE",
      gatewaySessionId: "cs_test_filter_2",
      createdAt: new Date("2026-12-03T10:00:00.000Z"),
    });

    const page = await apiCall(
      server.baseUrl,
      "GET",
      "/payments?page=1&limit=1&status=SUCCEEDED&gateway=STRIPE",
      world.ownerToken,
      world.merchantId,
    );
    expect(page.status).toBe(200);
    expect(page.body.meta).toMatchObject({ page: 1, limit: 1, total: 2, totalPages: 2 });
    expect(page.body.data).toHaveLength(1);

    const search = await apiCall(server.baseUrl, "GET", "/payments?search=bank-123", world.ownerToken, world.merchantId);
    expect(search.body.data).toHaveLength(1);
    expect(search.body.data[0].reference).toBe("bank-123");

    const byInvoice = await apiCall(
      server.baseUrl,
      "GET",
      `/payments?invoiceId=${world.invoiceId}&from=2026-12-02&to=2026-12-02`,
      world.ownerToken,
      world.merchantId,
    );
    expect(byInvoice.body.data).toHaveLength(1);
    expect(byInvoice.body.data[0].status).toBe("FAILED");

    const badRange = await apiCall(server.baseUrl, "GET", "/payments?from=2026-12-05&to=2026-12-01", world.ownerToken, world.merchantId);
    expect(badRange.status).toBe(400);
  });

  it("never lets another merchant's history include these payments and rejects anonymous access", async () => {
    await makePayment(world.merchantId, world.invoiceId, { gateway: "STRIPE", gatewaySessionId: "cs_test_private" });
    const otherList = await apiCall(server.baseUrl, "GET", "/payments", other.ownerToken, other.merchantId);
    expect(otherList.status).toBe(200);
    expect(otherList.body.data).toHaveLength(0);

    const unauth = await apiCall(server.baseUrl, "GET", "/payments", undefined, world.merchantId);
    expect(unauth.status).toBe(401);
  });
});
