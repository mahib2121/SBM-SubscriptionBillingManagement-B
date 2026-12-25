import crypto from "crypto";
import { Prisma, type InvoiceStatus, type SubscriptionStatus } from "../../src/generated/prisma/client";
import { prisma } from "../../src/app/lib/prisma";
import config from "../../src/app/config";
import { jwtUtils } from "../../src/app/utils/jwt";

export interface PaymentWorld {
  run: string;
  ownerId: string;
  adminId: string;
  merchantId: string;
  customerId: string;
  planId: string;
  productId: string;
  subscriptionId: string;
  invoiceId: string;
  ownerToken: string;
  adminToken: string;
}

const tokenFor = (user: { id: string; email: string; name: string }) =>
  jwtUtils.createToken(
    { userId: user.id, email: user.email, name: user.name, platformRole: "USER" },
    config.jwt_access_secret,
    "15m",
  );

export async function createPaymentWorld(options: {
  invoiceStatus?: InvoiceStatus;
  subscriptionStatus?: SubscriptionStatus;
  total?: string;
  amountPaid?: string;
  currency?: string;
  billToEmail?: string;
} = {}): Promise<PaymentWorld> {
  const run = crypto.randomBytes(5).toString("hex");
  const owner = await prisma.user.create({
    data: { email: `pay-owner-${run}@test.local`, name: "Owner", passwordHash: "x" },
  });
  const admin = await prisma.user.create({
    data: { email: `pay-admin-${run}@test.local`, name: "Admin", passwordHash: "x" },
  });
  const merchant = await prisma.merchant.create({
    data: { name: `Pay Merchant ${run}`, slug: `pay-${run}`, defaultCurrency: options.currency ?? "BDT" },
  });
  await prisma.membership.createMany({
    data: [
      { userId: owner.id, merchantId: merchant.id, role: "OWNER" },
      { userId: admin.id, merchantId: merchant.id, role: "ADMIN" },
    ],
  });
  const customer = await prisma.customer.create({
    data: {
      merchantId: merchant.id,
      name: "Customer A",
      email: options.billToEmail ?? `customer-${run}@test.local`,
    },
  });
  const product = await prisma.product.create({
    data: { merchantId: merchant.id, name: `Product ${run}` },
  });
  const plan = await prisma.plan.create({
    data: {
      merchantId: merchant.id,
      productId: product.id,
      name: "Monthly",
      amount: new Prisma.Decimal(options.total ?? "2875.00"),
      currency: options.currency ?? "BDT",
    },
  });
  const now = new Date();
  const next = new Date(now.getTime() + 30 * 24 * 3600 * 1000);
  const subscription = await prisma.subscription.create({
    data: {
      merchantId: merchant.id,
      customerId: customer.id,
      planId: plan.id,
      status: options.subscriptionStatus ?? "ACTIVE",
      amount: new Prisma.Decimal(options.total ?? "2875.00"),
      currency: options.currency ?? "BDT",
      interval: "MONTH",
      intervalCount: 1,
      startDate: now,
      currentPeriodStart: now,
      currentPeriodEnd: next,
      billingAnchorDay: now.getUTCDate(),
      nextBillingAt: next,
    },
  });
  const invoice = await prisma.invoice.create({
    data: {
      merchantId: merchant.id,
      customerId: customer.id,
      subscriptionId: subscription.id,
      number: `INV-${run}-1`,
      status: options.invoiceStatus ?? "OPEN",
      periodStart: now,
      periodEnd: next,
      currency: options.currency ?? "BDT",
      subtotal: new Prisma.Decimal(options.total ?? "2875.00"),
      vatRate: new Prisma.Decimal("0"),
      vatAmount: new Prisma.Decimal("0"),
      total: new Prisma.Decimal(options.total ?? "2875.00"),
      amountPaid: new Prisma.Decimal(options.amountPaid ?? "0.00"),
      billToName: customer.name,
      billToEmail: options.billToEmail ?? customer.email,
      dueDate: next,
      issuedAt: now,
      ...((options.invoiceStatus ?? "OPEN") === "PAID" ? { paidAt: now } : {}),
      ...((options.invoiceStatus ?? "OPEN") === "VOID" ? { voidedAt: now, voidReason: "test" } : {}),
    },
  });

  return {
    run,
    ownerId: owner.id,
    adminId: admin.id,
    merchantId: merchant.id,
    customerId: customer.id,
    planId: plan.id,
    productId: product.id,
    subscriptionId: subscription.id,
    invoiceId: invoice.id,
    ownerToken: tokenFor(owner),
    adminToken: tokenFor(admin),
  };
}

export async function addInvoice(
  world: PaymentWorld,
  suffix: string,
  options: { status?: InvoiceStatus; total?: string; amountPaid?: string; periodOffsetDays?: number } = {},
) {
  const now = new Date();
  const start = new Date(now.getTime() + (options.periodOffsetDays ?? 31) * 24 * 3600 * 1000);
  const end = new Date(start.getTime() + 30 * 24 * 3600 * 1000);
  return prisma.invoice.create({
    data: {
      merchantId: world.merchantId,
      customerId: world.customerId,
      subscriptionId: world.subscriptionId,
      number: `INV-${world.run}-${suffix}`,
      status: options.status ?? "OPEN",
      periodStart: start,
      periodEnd: end,
      currency: "BDT",
      subtotal: new Prisma.Decimal(options.total ?? "2875.00"),
      total: new Prisma.Decimal(options.total ?? "2875.00"),
      amountPaid: new Prisma.Decimal(options.amountPaid ?? "0.00"),
      billToName: "Customer A",
      billToEmail: `customer-${world.run}@test.local`,
      dueDate: end,
      issuedAt: now,
    },
  });
}

export async function cleanupWorlds(...worlds: (PaymentWorld | undefined)[]): Promise<void> {
  for (const world of worlds) {
    if (!world) continue;
    const merchantId = world.merchantId;
    await prisma.notification.deleteMany({ where: { merchantId } });
    await prisma.webhookEvent.deleteMany({ where: { merchantId } });
    await prisma.payment.deleteMany({ where: { merchantId } });
    await prisma.activityLog.deleteMany({ where: { merchantId } });
    await prisma.subscriptionEvent.deleteMany({ where: { merchantId } });
    await prisma.invoice.deleteMany({ where: { merchantId } });
    await prisma.subscription.deleteMany({ where: { merchantId } });
    await prisma.plan.deleteMany({ where: { merchantId } });
    await prisma.product.deleteMany({ where: { merchantId } });
    await prisma.customer.deleteMany({ where: { merchantId } });
    await prisma.membership.deleteMany({ where: { merchantId } });
    await prisma.merchant.deleteMany({ where: { id: merchantId } });
    await prisma.user.deleteMany({ where: { id: { in: [world.ownerId, world.adminId] } } });
  }
}

export const apiCall = async (
  baseUrl: string,
  method: string,
  path: string,
  token: string | undefined,
  merchantId: string | undefined,
  body?: unknown,
  headers: Record<string, string> = {},
) => {
  const res = await fetch(`${baseUrl}/api/v1${path}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(merchantId ? { "x-merchant-id": merchantId } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
};
