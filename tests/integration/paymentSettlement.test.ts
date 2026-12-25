import crypto from "crypto";
import { Prisma } from "../../src/generated/prisma/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import app from "../../src/app";
import { prisma } from "../../src/app/lib/prisma";
import { setStripeGatewayForTests } from "../../src/app/module/gateway/gateway.service";
import { mailer } from "../../src/app/lib/mailer";
import config from "../../src/app/config";
import type { VerifiedWebhookEvent } from "../../src/app/module/gateway/gateway.interface";
import { startServer } from "../helpers/httpServer";
import { apiCall, addInvoice, cleanupWorlds, createPaymentWorld, type PaymentWorld } from "../helpers/paymentFixtures";
import { FakeStripeGateway, makeSignedStripeGateway } from "../helpers/fakeStripeGateway";
import {
  activateSubscriptionAfterFullPayment,
  applyPaymentToInvoice,
  lockInvoiceForPayment,
  PAYMENT_TX_OPTIONS,
} from "../../src/app/module/payment/payment.settlement";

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
  vi.restoreAllMocks();
  setStripeGatewayForTests(undefined);
  await cleanupWorlds(world);
});

async function pendingPayment(options: { amount?: string; currency?: string; sessionId?: string; gatewayTxnId?: string } = {}) {
  const sessionId = options.sessionId ?? `cs_test_${crypto.randomBytes(5).toString("hex")}`;
  const payment = await prisma.payment.create({
    data: {
      merchantId: world.merchantId,
      invoiceId: world.invoiceId,
      amount: new Prisma.Decimal(options.amount ?? "2875.00"),
      currency: options.currency ?? "BDT",
      gateway: "STRIPE",
      status: "PENDING",
      gatewaySessionId: sessionId,
      gatewayTxnId: options.gatewayTxnId ?? null,
    },
  });
  return { payment, sessionId };
}

function paidEvent(
  payment: { id: string; merchantId: string; invoiceId: string },
  sessionId: string,
  overrides: {
    eventId?: string;
    type?: string;
    amountTotal?: number | null;
    currency?: string | null;
    paymentStatus?: "paid" | "unpaid" | "no_payment_required";
    sessionStatus?: string;
    paymentIntentId?: string | null;
    metadata?: Record<string, string>;
  } = {},
): VerifiedWebhookEvent {
  return {
    eventId: overrides.eventId ?? `evt_${crypto.randomBytes(6).toString("hex")}`,
    eventType: overrides.type ?? "checkout.session.completed",
    eventCreated: new Date("2027-01-05T10:00:00.000Z"),
    livemode: false,
    payload: { id: "signed-test-event" },
    session: {
      id: sessionId,
      status: overrides.sessionStatus ?? "complete",
      paymentStatus: overrides.paymentStatus ?? "paid",
      amountTotal: overrides.amountTotal === undefined ? 287500 : overrides.amountTotal,
      currency: overrides.currency === undefined ? "BDT" : overrides.currency,
      paymentIntentId: overrides.paymentIntentId === undefined ? "pi_test_1" : overrides.paymentIntentId,
      metadata: overrides.metadata ?? {
        paymentId: payment.id,
        invoiceId: payment.invoiceId,
        merchantId: payment.merchantId,
      },
    },
  };
}

async function sendEvent(event: VerifiedWebhookEvent) {
  fake.webhookEvent = event;
  return apiCall(server.baseUrl, "POST", "/webhooks/stripe", undefined, undefined, event.payload, {
    "stripe-signature": "sig_test",
  });
}

describe("Stripe atomic settlement", () => {
  it("applies a partial payment, leaves the subscription unchanged and records the receipt", async () => {
    const { payment, sessionId } = await pendingPayment({ amount: "1000.00" });
    const event = paidEvent(payment, sessionId, { amountTotal: 100000 });

    const res = await sendEvent(event);
    expect(res.status).toBe(200);

    const [invoice, saved, subscription, notification] = await Promise.all([
      prisma.invoice.findUniqueOrThrow({ where: { id: world.invoiceId } }),
      prisma.payment.findUniqueOrThrow({ where: { id: payment.id } }),
      prisma.subscription.findUniqueOrThrow({ where: { id: world.subscriptionId } }),
      prisma.notification.findFirst({ where: { relatedEntityId: payment.id, type: "PAYMENT_RECEIPT" } }),
    ]);
    expect(invoice).toMatchObject({ status: "PARTIALLY_PAID" });
    expect(invoice.amountPaid.toFixed(2)).toBe("1000.00");
    expect(invoice.total.toFixed(2)).toBe("2875.00");
    expect(invoice.paidAt).toBeNull();
    expect(saved).toMatchObject({ status: "SUCCEEDED", gatewayTxnId: "pi_test_1" });
    expect(saved.paidAt?.toISOString()).toBe("2027-01-05T10:00:00.000Z");
    expect(subscription.status).toBe("ACTIVE");
    expect(notification).not.toBeNull();
    const eventRow = await prisma.webhookEvent.findUniqueOrThrow({
      where: { gateway_eventId: { gateway: "STRIPE", eventId: event.eventId } },
    });
    expect(eventRow.processedAt).not.toBeNull();
    expect(eventRow.error).toBeNull();
    expect(eventRow.merchantId).toBe(world.merchantId);
  });

  it("settles multiple partial payments and marks the invoice PAID only on the last one", async () => {
    const first = await pendingPayment({ amount: "1000.00" });
    await sendEvent(paidEvent(first.payment, first.sessionId, { amountTotal: 100000, paymentIntentId: "pi_1" }));
    let invoice = await prisma.invoice.findUniqueOrThrow({ where: { id: world.invoiceId } });
    expect(invoice.amountPaid.toFixed(2)).toBe("1000.00");
    expect(invoice.status).toBe("PARTIALLY_PAID");

    const second = await pendingPayment({ amount: "1875.00" });
    await sendEvent(paidEvent(second.payment, second.sessionId, { amountTotal: 187500, paymentIntentId: "pi_2" }));
    invoice = await prisma.invoice.findUniqueOrThrow({ where: { id: world.invoiceId } });
    expect(invoice.amountPaid.toFixed(2)).toBe("2875.00");
    expect(invoice.status).toBe("PAID");
    expect(invoice.paidAt).not.toBeNull();
  });

  it("keeps OVERDUE after a partial payment and marks it PAID after the balance", async () => {
    await prisma.invoice.update({ where: { id: world.invoiceId }, data: { status: "OVERDUE" } });
    const first = await pendingPayment({ amount: "1000.00" });
    await sendEvent(paidEvent(first.payment, first.sessionId, { amountTotal: 100000, paymentIntentId: "pi_o1" }));
    let invoice = await prisma.invoice.findUniqueOrThrow({ where: { id: world.invoiceId } });
    expect(invoice.status).toBe("OVERDUE");
    expect(invoice.amountPaid.toFixed(2)).toBe("1000.00");

    const second = await pendingPayment({ amount: "1875.00" });
    await sendEvent(paidEvent(second.payment, second.sessionId, { amountTotal: 187500, paymentIntentId: "pi_o2" }));
    invoice = await prisma.invoice.findUniqueOrThrow({ where: { id: world.invoiceId } });
    expect(invoice.status).toBe("PAID");
  });

  it("activates a PAST_DUE subscription after full payment and writes ACTIVATED event", async () => {
    await prisma.subscription.update({ where: { id: world.subscriptionId }, data: { status: "PAST_DUE" } });
    const { payment, sessionId } = await pendingPayment();

    const res = await sendEvent(paidEvent(payment, sessionId));
    expect(res.status).toBe(200);

    const [invoice, subscription, events, logs] = await Promise.all([
      prisma.invoice.findUniqueOrThrow({ where: { id: world.invoiceId } }),
      prisma.subscription.findUniqueOrThrow({ where: { id: world.subscriptionId } }),
      prisma.subscriptionEvent.findMany({ where: { subscriptionId: world.subscriptionId, type: "ACTIVATED" } }),
      prisma.activityLog.findMany({ where: { merchantId: world.merchantId, action: "payment.succeeded" } }),
    ]);
    expect(invoice.status).toBe("PAID");
    expect(subscription.status).toBe("ACTIVE");
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ fromStatus: "PAST_DUE", toStatus: "ACTIVE" });
    expect(logs).toHaveLength(1);
    expect(logs[0].actorUserId).toBeNull();
  });

  it.each(["CANCELED", "EXPIRED", "PAUSED", "ACTIVE", "TRIALING"] as const)(
    "never reactivates a %s subscription",
    async (status) => {
      await prisma.subscription.update({ where: { id: world.subscriptionId }, data: { status } });
      const { payment, sessionId } = await pendingPayment();
      await sendEvent(paidEvent(payment, sessionId));
      const subscription = await prisma.subscription.findUniqueOrThrow({ where: { id: world.subscriptionId } });
      expect(subscription.status).toBe(status);
      expect(await prisma.subscriptionEvent.count({ where: { subscriptionId: world.subscriptionId, type: "ACTIVATED" } })).toBe(0);
    },
  );

  it("activates PAST_DUE after two invoices are paid concurrently", async () => {
    const secondInvoice = await addInvoice(world, "concurrent-pay", { periodOffsetDays: 120 });
    await prisma.subscription.update({ where: { id: world.subscriptionId }, data: { status: "PAST_DUE" } });
    const first = await prisma.payment.create({
      data: {
        merchantId: world.merchantId,
        invoiceId: world.invoiceId,
        amount: new Prisma.Decimal("2875.00"),
        currency: "BDT",
        gateway: "STRIPE",
        status: "PENDING",
        gatewaySessionId: "cs_test_sub_race_1",
      },
    });
    const second = await prisma.payment.create({
      data: {
        merchantId: world.merchantId,
        invoiceId: secondInvoice.id,
        amount: new Prisma.Decimal("2875.00"),
        currency: "BDT",
        gateway: "STRIPE",
        status: "PENDING",
        gatewaySessionId: "cs_test_sub_race_2",
      },
    });
    const one = paidEvent(first, "cs_test_sub_race_1", { eventId: "evt_sub_race_1", paymentIntentId: "pi_sub_race_1" });
    const two = paidEvent(second, "cs_test_sub_race_2", { eventId: "evt_sub_race_2", paymentIntentId: "pi_sub_race_2" });
    fake.verifyAndRetrieveWebhook.mockImplementationOnce(async () => one).mockImplementationOnce(async () => two);

    const payload = { id: "signed-test-event" };
    const [a, b] = await Promise.all([
      apiCall(server.baseUrl, "POST", "/webhooks/stripe", undefined, undefined, payload, { "stripe-signature": "sig" }),
      apiCall(server.baseUrl, "POST", "/webhooks/stripe", undefined, undefined, payload, { "stripe-signature": "sig" }),
    ]);

    expect([a.status, b.status]).toEqual([200, 200]);
    const [invoiceOne, invoiceTwo, subscription, events] = await Promise.all([
      prisma.invoice.findUniqueOrThrow({ where: { id: world.invoiceId } }),
      prisma.invoice.findUniqueOrThrow({ where: { id: secondInvoice.id } }),
      prisma.subscription.findUniqueOrThrow({ where: { id: world.subscriptionId } }),
      prisma.subscriptionEvent.findMany({ where: { subscriptionId: world.subscriptionId, type: "ACTIVATED" } }),
    ]);
    expect([invoiceOne.status, invoiceTwo.status]).toEqual(["PAID", "PAID"]);
    expect(subscription.status).toBe("ACTIVE");
    expect(events).toHaveLength(1);
  });

  it("serializes subscription activation across invoices to avoid a lost ACTIVATED transition", async () => {
    const secondInvoice = await addInvoice(world, "activation-race", { periodOffsetDays: 150 });
    await prisma.subscription.update({ where: { id: world.subscriptionId }, data: { status: "PAST_DUE" } });

    let ready = 0;
    let releaseBarrier!: () => void;
    const barrier = new Promise<void>((resolve) => {
      releaseBarrier = resolve;
    });
    const markReady = () => {
      ready += 1;
      if (ready === 2) releaseBarrier();
    };
    const paidAt = new Date("2027-01-05T10:00:00.000Z");

    const settleInvoice = (invoiceId: string, paymentId: string) =>
      prisma.$transaction(async (tx) => {
        const invoice = await lockInvoiceForPayment(tx, world.merchantId, invoiceId);
        if (!invoice) throw new Error("invoice missing");
        const paid = await applyPaymentToInvoice(tx, invoice, invoice.total, paidAt);
        markReady();
        await barrier;
        const activation = await activateSubscriptionAfterFullPayment(tx, paid, paymentId, paidAt);
        // Hold this transaction open after activation so concurrent activation work
        // cannot pass unless it waits for the subscription row lock.
        await new Promise((resolve) => setTimeout(resolve, 300));
        return activation;
      }, PAYMENT_TX_OPTIONS);

    const [firstActivation, secondActivation] = await Promise.all([
      settleInvoice(world.invoiceId, "pay_activation_race_1"),
      settleInvoice(secondInvoice.id, "pay_activation_race_2"),
    ]);

    const [subscription, events] = await Promise.all([
      prisma.subscription.findUniqueOrThrow({ where: { id: world.subscriptionId } }),
      prisma.subscriptionEvent.findMany({ where: { subscriptionId: world.subscriptionId, type: "ACTIVATED" } }),
    ]);
    expect([firstActivation, secondActivation].filter(Boolean)).toHaveLength(1);
    expect(subscription.status).toBe("ACTIVE");
    expect(events).toHaveLength(1);
  });

  it("does not activate PAST_DUE while another invoice remains unpaid", async () => {
    await prisma.subscription.update({ where: { id: world.subscriptionId }, data: { status: "PAST_DUE" } });
    await addInvoice(world, "blocking", { periodOffsetDays: 90, status: "OPEN" });
    const { payment, sessionId } = await pendingPayment();
    await sendEvent(paidEvent(payment, sessionId));
    const [invoice, subscription] = await Promise.all([
      prisma.invoice.findUniqueOrThrow({ where: { id: world.invoiceId } }),
      prisma.subscription.findUniqueOrThrow({ where: { id: world.subscriptionId } }),
    ]);
    expect(invoice.status).toBe("PAID");
    expect(subscription.status).toBe("PAST_DUE");
  });

  it("ignores the same event twice and applies the payment once", async () => {
    const { payment, sessionId } = await pendingPayment();
    const event = paidEvent(payment, sessionId);

    expect((await sendEvent(event)).status).toBe(200);
    const duplicate = await sendEvent(event);
    expect(duplicate.status).toBe(200);
    expect(duplicate.body.data.duplicate).toBe(true);

    const invoice = await prisma.invoice.findUniqueOrThrow({ where: { id: world.invoiceId } });
    expect(invoice.amountPaid.toFixed(2)).toBe("2875.00");
    expect(await prisma.webhookEvent.count({ where: { gateway: "STRIPE", eventId: event.eventId } })).toBe(1);
  });

  it("does not double-apply different success events for the same payment", async () => {
    const { payment, sessionId } = await pendingPayment();
    await sendEvent(paidEvent(payment, sessionId, { eventId: "evt_success_one", paymentIntentId: "pi_same" }));
    const second = await sendEvent(
      paidEvent(payment, sessionId, { eventId: "evt_success_two", paymentIntentId: "pi_same" }),
    );
    expect(second.status).toBe(200);
    const invoice = await prisma.invoice.findUniqueOrThrow({ where: { id: world.invoiceId } });
    expect(invoice.amountPaid.toFixed(2)).toBe("2875.00");
    expect(await prisma.webhookEvent.count({ where: { gateway: "STRIPE", merchantId: world.merchantId } })).toBe(2);
  });

  it("never overwrites a successful payment with a late failure event", async () => {
    const { payment, sessionId } = await pendingPayment();
    await sendEvent(paidEvent(payment, sessionId, { eventId: "evt_paid", paymentIntentId: "pi_paid" }));
    const late = await sendEvent(
      paidEvent(payment, sessionId, {
        eventId: "evt_late_fail",
        type: "checkout.session.async_payment_failed",
        paymentStatus: "unpaid",
        paymentIntentId: "pi_paid",
      }),
    );
    expect(late.status).toBe(200);
    const saved = await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
    const invoice = await prisma.invoice.findUniqueOrThrow({ where: { id: world.invoiceId } });
    expect(saved.status).toBe("SUCCEEDED");
    expect(invoice.status).toBe("PAID");
  });

  it("keeps an unpaid completed session pending until async_payment_succeeded", async () => {
    const { payment, sessionId } = await pendingPayment();
    await sendEvent(
      paidEvent(payment, sessionId, {
        eventId: "evt_completed_unpaid",
        paymentStatus: "unpaid",
        paymentIntentId: "pi_async",
      }),
    );
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe("PENDING");
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: world.invoiceId } })).status).toBe("OPEN");

    await sendEvent(
      paidEvent(payment, sessionId, {
        eventId: "evt_async_success",
        type: "checkout.session.async_payment_succeeded",
        paymentStatus: "paid",
        paymentIntentId: "pi_async",
      }),
    );
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe("SUCCEEDED");
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: world.invoiceId } })).status).toBe("PAID");
  });

  it("marks async failure FAILED without touching the invoice, and allows a later verified success", async () => {
    const { payment, sessionId } = await pendingPayment();
    await sendEvent(
      paidEvent(payment, sessionId, {
        eventId: "evt_async_fail",
        type: "checkout.session.async_payment_failed",
        paymentStatus: "unpaid",
        paymentIntentId: "pi_async_fail",
      }),
    );
    let saved = await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
    let invoice = await prisma.invoice.findUniqueOrThrow({ where: { id: world.invoiceId } });
    expect(saved.status).toBe("FAILED");
    expect(invoice.amountPaid.toFixed(2)).toBe("0.00");
    expect(invoice.status).toBe("OPEN");

    await sendEvent(
      paidEvent(payment, sessionId, {
        eventId: "evt_async_late_success",
        type: "checkout.session.async_payment_succeeded",
        paymentStatus: "paid",
        paymentIntentId: "pi_async_fail",
      }),
    );
    saved = await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
    invoice = await prisma.invoice.findUniqueOrThrow({ where: { id: world.invoiceId } });
    expect(saved.status).toBe("SUCCEEDED");
    expect(invoice.status).toBe("PAID");
  });

  it("rejects amount and currency mismatches without changing payment or invoice", async () => {
    const { payment, sessionId } = await pendingPayment();
    const badAmount = paidEvent(payment, sessionId, { eventId: "evt_bad_amount", amountTotal: 287499 });
    expect((await sendEvent(badAmount)).status).toBe(200);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe("PENDING");
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: world.invoiceId } })).amountPaid.toFixed(2)).toBe("0.00");
    expect((await prisma.webhookEvent.findUniqueOrThrow({ where: { gateway_eventId: { gateway: "STRIPE", eventId: "evt_bad_amount" } } })).error).toBe("PAYMENT_AMOUNT_OR_CURRENCY_MISMATCH");

    const badCurrency = paidEvent(payment, sessionId, { eventId: "evt_bad_currency", currency: "USD" });
    expect((await sendEvent(badCurrency)).status).toBe(200);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe("PENDING");
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: world.invoiceId } })).amountPaid.toFixed(2)).toBe("0.00");
  });

  it("records unknown payments and incorrect metadata as processed webhook errors", async () => {
    const { payment, sessionId } = await pendingPayment();
    const wrongMetadata = paidEvent(payment, sessionId, {
      eventId: "evt_wrong_owner",
      metadata: { paymentId: payment.id, invoiceId: payment.invoiceId, merchantId: "merchant_other" },
    });
    expect((await sendEvent(wrongMetadata)).status).toBe(200);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe("PENDING");

    const unknown = paidEvent(
      { id: "pay_missing", merchantId: world.merchantId, invoiceId: world.invoiceId },
      "cs_test_unknown",
      { eventId: "evt_unknown" },
    );
    expect((await sendEvent(unknown)).status).toBe(200);
    const row = await prisma.webhookEvent.findUniqueOrThrow({
      where: { gateway_eventId: { gateway: "STRIPE", eventId: "evt_unknown" } },
    });
    expect(row.error).toBe("PAYMENT_NOT_FOUND");
    expect(row.processedAt).not.toBeNull();
  });

  it("records a confirmed charge as unapplied instead of overpaying a PAID or VOID invoice", async () => {
    const { payment, sessionId } = await pendingPayment();
    await prisma.invoice.update({
      where: { id: world.invoiceId },
      data: { status: "PAID", amountPaid: new Prisma.Decimal("2875.00"), paidAt: new Date() },
    });
    const event = paidEvent(payment, sessionId, { eventId: "evt_unapplied" });
    const res = await sendEvent(event);
    expect(res.status).toBe(200);

    const [invoice, saved, row] = await Promise.all([
      prisma.invoice.findUniqueOrThrow({ where: { id: world.invoiceId } }),
      prisma.payment.findUniqueOrThrow({ where: { id: payment.id } }),
      prisma.webhookEvent.findUniqueOrThrow({ where: { gateway_eventId: { gateway: "STRIPE", eventId: "evt_unapplied" } } }),
    ]);
    expect(invoice.amountPaid.toFixed(2)).toBe("2875.00");
    expect(saved.status).toBe("SUCCEEDED");
    expect(saved.note).toContain("not applied");
    expect(row.error).toContain("PAYMENT_NOT_APPLIED");
  });

  it("rolls back the event and invoice when the transaction fails, then succeeds on retry", async () => {
    const { payment, sessionId } = await pendingPayment();
    const other = await prisma.payment.create({
      data: {
        merchantId: world.merchantId,
        invoiceId: world.invoiceId,
        amount: new Prisma.Decimal("1.00"),
        currency: "BDT",
        gateway: "STRIPE",
        status: "PENDING",
        gatewayTxnId: "pi_conflict",
      },
    });
    const event = paidEvent(payment, sessionId, { eventId: "evt_rollback", paymentIntentId: "pi_conflict" });

    const failed = await sendEvent(event);
    expect(failed.status).toBe(500);
    expect(failed.body.code).toBe("WEBHOOK_PROCESSING_FAILED");
    let invoice = await prisma.invoice.findUniqueOrThrow({ where: { id: world.invoiceId } });
    expect(invoice.status).toBe("OPEN");
    expect(invoice.amountPaid.toFixed(2)).toBe("0.00");
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe("PENDING");
    expect(await prisma.webhookEvent.count({ where: { gateway: "STRIPE", eventId: "evt_rollback" } })).toBe(0);

    await prisma.payment.update({ where: { id: other.id }, data: { gatewayTxnId: null } });
    const retried = await sendEvent(event);
    expect(retried.status).toBe(200);
    invoice = await prisma.invoice.findUniqueOrThrow({ where: { id: world.invoiceId } });
    expect(invoice.status).toBe("PAID");
    expect(await prisma.webhookEvent.count({ where: { gateway: "STRIPE", eventId: "evt_rollback" } })).toBe(1);
  });

  it("serializes two distinct success events for one payment", async () => {
    const { payment, sessionId } = await pendingPayment();
    const one = paidEvent(payment, sessionId, { eventId: "evt_concurrent_1", paymentIntentId: "pi_conc" });
    const two = paidEvent(payment, sessionId, { eventId: "evt_concurrent_2", paymentIntentId: "pi_conc" });
    fake.verifyAndRetrieveWebhook
      .mockImplementationOnce(async () => one)
      .mockImplementationOnce(async () => two);

    const payload = { id: "signed-test-event" };
    const [a, b] = await Promise.all([
      apiCall(server.baseUrl, "POST", "/webhooks/stripe", undefined, undefined, payload, { "stripe-signature": "sig" }),
      apiCall(server.baseUrl, "POST", "/webhooks/stripe", undefined, undefined, payload, { "stripe-signature": "sig" }),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const invoice = await prisma.invoice.findUniqueOrThrow({ where: { id: world.invoiceId } });
    expect(invoice.amountPaid.toFixed(2)).toBe("2875.00");
    expect(await prisma.webhookEvent.count({ where: { gateway: "STRIPE", eventId: { in: ["evt_concurrent_1", "evt_concurrent_2"] } } })).toBe(2);
  });

  it("prevents overpayment when two different payments settle concurrently", async () => {
    const first = await pendingPayment({ sessionId: "cs_test_race_1" });
    const second = await pendingPayment({ sessionId: "cs_test_race_2" });
    const one = paidEvent(first.payment, first.sessionId, { eventId: "evt_race_1", paymentIntentId: "pi_race_1" });
    const two = paidEvent(second.payment, second.sessionId, { eventId: "evt_race_2", paymentIntentId: "pi_race_2" });
    fake.verifyAndRetrieveWebhook.mockImplementationOnce(async () => one).mockImplementationOnce(async () => two);

    const payload = { id: "signed-test-event" };
    const [a, b] = await Promise.all([
      apiCall(server.baseUrl, "POST", "/webhooks/stripe", undefined, undefined, payload, { "stripe-signature": "sig" }),
      apiCall(server.baseUrl, "POST", "/webhooks/stripe", undefined, undefined, payload, { "stripe-signature": "sig" }),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const invoice = await prisma.invoice.findUniqueOrThrow({ where: { id: world.invoiceId } });
    expect(invoice.amountPaid.toFixed(2)).toBe("2875.00");
    const payments = await prisma.payment.findMany({ where: { invoiceId: world.invoiceId } });
    expect(payments.every((p) => p.status === "SUCCEEDED")).toBe(true);
    const errors = await prisma.webhookEvent.findMany({ where: { merchantId: world.merchantId }, select: { error: true } });
    expect(errors.some((e) => e.error?.includes("PAYMENT_NOT_APPLIED"))).toBe(true);
  });

  it("does not pretend a receipt was sent when SMTP is not configured", async () => {
    const { payment, sessionId } = await pendingPayment();
    const res = await sendEvent(paidEvent(payment, sessionId, { eventId: "evt_no_smtp" }));
    expect(res.status).toBe(200);

    await vi.waitFor(
      async () => {
        const notification = await prisma.notification.findFirstOrThrow({ where: { relatedEntityId: payment.id } });
        expect(notification.status).toBe("FAILED");
        expect(notification.error).toBe("SMTP_NOT_CONFIGURED");
        expect(notification.sentAt).toBeNull();
      },
      { timeout: 20_000, interval: 500 },
    );
  });

  it("sends the receipt to the invoice email and marks it SENT", async () => {
    const previousHost = config.smtp.host;
    config.smtp.host = "smtp.test.local";
    const sendMail = vi.spyOn(mailer, "sendMail").mockResolvedValue({ messageId: "smtp-test-1" });
    try {
      const { payment, sessionId } = await pendingPayment();
      const res = await sendEvent(paidEvent(payment, sessionId, { eventId: "evt_receipt_sent" }));
      expect(res.status).toBe(200);

      await vi.waitFor(
        async () => {
          const notification = await prisma.notification.findFirstOrThrow({
            where: { relatedEntityId: payment.id, type: "PAYMENT_RECEIPT" },
          });
          expect(notification.status).toBe("SENT");
          expect(notification.error).toBeNull();
          expect(notification.sentAt).not.toBeNull();
        },
        { timeout: 20_000, interval: 250 },
      );
      expect(sendMail).toHaveBeenCalledTimes(1);
      expect(sendMail.mock.calls[0][0]).toMatchObject({
        to: `customer-${world.run}@test.local`,
        subject: "Payment receipt for invoice INV-" + world.run + "-1",
      });
    } finally {
      config.smtp.host = previousHost;
    }
  });

  it("keeps settlement committed when receipt email delivery fails", async () => {
    const previousHost = config.smtp.host;
    config.smtp.host = "smtp.test.local";
    vi.spyOn(mailer, "sendMail").mockRejectedValueOnce(new Error("SMTP unavailable"));
    try {
      const { payment, sessionId } = await pendingPayment();
      const res = await sendEvent(paidEvent(payment, sessionId, { eventId: "evt_mail_fail" }));
      expect(res.status).toBe(200);
      const invoice = await prisma.invoice.findUniqueOrThrow({ where: { id: world.invoiceId } });
      expect(invoice.status).toBe("PAID");

      await vi.waitFor(
        async () => {
          const notification = await prisma.notification.findFirstOrThrow({ where: { relatedEntityId: payment.id } });
          expect(notification.status).toBe("FAILED");
          expect(notification.error).toBe("EMAIL_SEND_FAILED");
        },
        { timeout: 15_000, interval: 250 },
      );
    } finally {
      config.smtp.host = previousHost;
    }
  });

  it("verifies the raw Stripe signature on the exact request bytes", async () => {
    const { payment, sessionId } = await pendingPayment();
    const signed = makeSignedStripeGateway("whsec_raw_body_test");
    signed.retrieve.mockResolvedValue({
      id: sessionId,
      status: "complete",
      payment_status: "paid",
      amount_total: 287500,
      currency: "bdt",
      payment_intent: "pi_signed_1",
      metadata: { paymentId: payment.id, invoiceId: payment.invoiceId, merchantId: payment.merchantId },
    });
    setStripeGatewayForTests(signed.gateway);

    const payload = JSON.stringify(
      {
        id: "evt_signed_raw",
        object: "event",
        type: "checkout.session.completed",
        livemode: false,
        created: 1_800_000_000,
        data: { object: { id: sessionId } },
      },
      null,
      2,
    );
    const signature = signed.sign(payload);
    const res = await fetch(`${server.baseUrl}/api/v1/webhooks/stripe`, {
      method: "POST",
      headers: { "content-type": "application/json", "stripe-signature": signature },
      body: payload,
    });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.received).toBe(true);
    expect(signed.retrieve).toHaveBeenCalledWith(sessionId, { expand: ["payment_intent"] });
    const invoice = await prisma.invoice.findUniqueOrThrow({ where: { id: world.invoiceId } });
    expect(invoice.status).toBe("PAID");
  });

  it("rejects an invalid Stripe signature with 400 and keeps the payment pending", async () => {
    const { payment, sessionId } = await pendingPayment();
    const signed = makeSignedStripeGateway("whsec_invalid_sig_test");
    setStripeGatewayForTests(signed.gateway);
    const payload = JSON.stringify({
      id: "evt_bad_sig",
      object: "event",
      type: "checkout.session.completed",
      livemode: false,
      created: 1_800_000_000,
      data: { object: { id: sessionId } },
    });
    const res = await fetch(`${server.baseUrl}/api/v1/webhooks/stripe`, {
      method: "POST",
      headers: { "content-type": "application/json", "stripe-signature": "t=1,v1=invalid" },
      body: payload,
    });
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.code).toBe("INVALID_WEBHOOK_SIGNATURE");
    const saved = await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
    expect(saved.status).toBe("PENDING");
    expect(await prisma.webhookEvent.count({ where: { eventId: "evt_bad_sig" } })).toBe(0);
  });
});
