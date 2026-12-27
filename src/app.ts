import { apiReference } from "@scalar/express-api-reference";
import cookieParser from "cookie-parser";
import cors from "cors";
import express, { Application, Request, Response } from "express";
import { rateLimit } from "express-rate-limit";
import httpStatus from "http-status";
import config from "./app/config";
import { openApiSpec } from "./app/docs/openapi";
import { globalErrorHandler } from "./app/middleware/globalErrorHandler";
import { notFound } from "./app/middleware/notFound";
import { ActivityRoutes } from "./app/module/activity/activity.route";
import { AnalyticsRoutes } from "./app/module/analytics/analytics.route";
import { AuthRoutes } from "./app/module/auth/auth.route";
import { SimulationRoutes } from "./app/module/billing/billing.route";
import { CustomerRoutes } from "./app/module/customer/customer.route";
import { InvoiceRoutes } from "./app/module/invoice/invoice.route";
import { InvitationRoutes, MemberRoutes } from "./app/module/member/member.route";
import { MerchantRoutes, MerchantsRoutes } from "./app/module/merchant/merchant.route";
import { PlanRoutes } from "./app/module/plan/plan.route";
import { PaymentRoutes } from "./app/module/payment/payment.route";
import { ProductRoutes } from "./app/module/product/product.route";
import { SubscriptionRoutes } from "./app/module/subscription/subscription.route";
import { WebhookRoutes } from "./app/module/webhook/webhook.route";
import { PayRoutes } from "./app/module/pay/pay.route";
import { NotificationRoutes } from "./app/module/notification/notification.route";
import { LedgerlyAiRoutes } from "./LedgerlyAI/ai.route";

const app: Application = express();

app.use(
  cors({
    origin: config.frontend_url,
    credentials: true,
  }),
);

const stripeWebhookLimiter = rateLimit({
  windowMs: 60_000,
  limit: 300,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { success: false, error: { code: "RATE_LIMITED", message: "Too many webhook requests" } },
});

// Stripe must receive the exact bytes it signed. Mount this before all body parsers.
app.use(
  "/api/v1/webhooks/stripe",
  stripeWebhookLimiter,
  express.raw({ type: "application/json", limit: "1mb" }),
  WebhookRoutes,
);

// Mount AI routes before default json parser so voice transcription gets its 6mb limit.
app.use("/api/v1/ai", LedgerlyAiRoutes);

// Enable URL-encoded form data parsing
app.use(express.urlencoded({ extended: true }));

// Middleware to parse JSON bodies
app.use(express.json());
app.use(cookieParser());

app.use("/api/v1/auth", AuthRoutes);
app.use("/api/v1/merchants", MerchantsRoutes);
app.use("/api/v1/merchant", MerchantRoutes);
app.use("/api/v1/members", MemberRoutes);
app.use("/api/v1/invitations", InvitationRoutes);
app.use("/api/v1/products", ProductRoutes);
app.use("/api/v1/plans", PlanRoutes);
app.use("/api/v1/customers", CustomerRoutes);
app.use("/api/v1/subscriptions", SubscriptionRoutes);
app.use("/api/v1/invoices", InvoiceRoutes);
app.use("/api/v1/analytics", AnalyticsRoutes);
app.use("/api/v1/activity", ActivityRoutes);
app.use("/api/v1/notifications", NotificationRoutes);
app.use("/api/v1/simulation", SimulationRoutes);
app.use("/api/v1", PaymentRoutes);
app.use("/api/v1/pay", PayRoutes);

app.get("/openapi.json", (_req: Request, res: Response) => {
  res.json(openApiSpec);
});

app.use(
  "/docs",
  apiReference({
    url: "/openapi.json",
  }),
);

// Basic route
app.get("/", async (_req: Request, res: Response) => {
  res.status(httpStatus.OK).json({
    success: true,
    message: "Welcome to Backend",
  });
});

app.use(notFound);
app.use(globalErrorHandler);

export default app;
