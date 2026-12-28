# Ledgerly — Subscription Billing Platform (Backend API)

## 1. Project Overview

### Live Links

- **Frontend Application:** [ledgerly-pixelhero.vercel.app](https://ledgerly-pixelhero.vercel.app)
- **Backend API:** [ledgerly-express-backend.vercel.app](https://ledgerly-express-backend.vercel.app)
- **Interactive API Documentation (Scalar / OpenAPI 3.1):** [ledgerly-express-backend.vercel.app/docs](https://ledgerly-express-backend.vercel.app/docs) ([raw spec](https://ledgerly-express-backend.vercel.app/openapi.json))

### Abstract

Ledgerly is a multi-tenant subscription billing REST API built for SaaS and recurring-revenue businesses in Bangladesh. Merchants define products and plans in BDT, subscribe customers with free trials and VAT-inclusive invoicing, collect payments online through Stripe Checkout or manually via bKash, Nagad, and bank transfer, and track recurring revenue in real time. An integrated read-only Gemini assistant (**Ledgerly AI**) answers live business questions in English, Bangla, and Banglish while enforcing the active user's role and tenant permissions through Express middleware.

---

## 2. User Journey by Role

### 2.1 Merchant Owner (`OWNER`)

```text
Register / Google Sign-In ──► Create Merchant Workspace (BDT, VAT %, Asia/Dhaka, Invoice Prefix)
   ├──► Invite Team Admins by Email ──► Manage Member Roles & Revoke Pending Invites
   ├──► Configure Products & Plans (Monthly / Yearly / Custom Interval, Trial Days, Setup Fee)
   ├──► Add Customers ──► Start Subscriptions (Trialing or Immediate Active Invoice)
   ├──► Issue & Manage Invoices ──► Copy Public Pay Link / Download A4 PDF / Record Manual Payment
   ├──► Advance Simulation Clock (+Days / Custom Date) ──► Trigger Renewal & Overdue Billing Runs
   └──► View MRR, Churn, Activity Audit Log, Alert Bell & Ask Ledgerly AI (all 21 GET tools)
```

### 2.2 Merchant Admin (`ADMIN`)

```text
Open Emailed Invite Link ──► Register or Sign In ──► Accept Invitation into Merchant Workspace
   ├──► Switch Active Business Workspace (`X-Merchant-Id`)
   ├──► Create & Update Products, Plans, Customers, and Subscriptions (Pause / Resume / Change Plan / Cancel)
   ├──► Generate Stripe Pay Links, Record Manual Payments (bKash / Nagad / Cash / Bank), or Void Unpaid Invoices
   ├──► Monitor Dashboard MRR Trend, Upcoming Renewals, Overdue Alerts, and Activity Feed
   └──► Ask Ledgerly AI in English, Bangla, or Banglish (Owner-only settings & team tools return 403)
```

### 2.3 Customer (Billed End-Client — No Login Required)

```text
Receive Invoice Email ──► Open Unguessable Public Pay Page (`/pay/:payToken`)
   ├──► Inspect Line Items, VAT Breakdown, Due Date, and Download Official A4 Invoice PDF
   ├──► Click "Pay Now" ──► Complete Card Payment on Hosted Stripe Checkout
   └──► Redirect to `/payment/success` ──► Server Verifies Session with Stripe ──► View Paid Receipt & Email Confirmation
```

### 2.4 Public Visitor & Platform Admin (`PLATFORM_ADMIN`)

```text
Public Visitor ──► Landing Page (`/`) ──► Ask Ledgerly AI Public Guide (Pricing, Billing, VAT & Stripe FAQs)

Platform Admin (`User.platformRole = PLATFORM_ADMIN`) ──► Cross-merchant operator flag stored on User alongside tenant memberships
```

---

## 3. Project Specification

| Category | Technology |
| --- | --- |
| Runtime & Framework | Node.js, Express.js 5, TypeScript (ESM) |
| ORM & Database | Prisma 7 (`@prisma/adapter-pg`) on PostgreSQL (Neon Serverless) |
| Authentication | JWT (`HttpOnly` rotating refresh tokens, `bcryptjs`, Google OAuth via `google-auth-library`) |
| Schema Validation | Zod 4 (`validateRequest` middleware for body, query, and params) |
| Online Payments | Stripe Checkout & Signed Webhooks (`stripe` SDK, test-mode guarded) |
| Background Jobs | `pg-boss` PostgreSQL queue worker (`src/worker.ts`) + sandbox Simulation Clock |
| AI Assistant & Voice | Google Gemini REST API (`gemini-2.5-flash-lite` / `gemini-2.5-flash` fallback chain) |
| PDF & Storage | `pdf-lib` (A4 invoice generator) with optional private `@vercel/blob` storage |
| Email Delivery | Nodemailer over SMTP (transactional invoice, receipt, reminder, trial, and invite templates) |
| API Documentation | OpenAPI 3.1 + Scalar Express API Reference (`/docs` and `/openapi.json`) |
| Build & Testing | `tsup` bundler, `tsx` dev runner, Vitest 4 (unit + isolated database integration suites) |
| Deployment | Vercel Serverless (`api/index.js` + `vercel.json`) |

---

## 4. Advanced Features

1. **Strict Multi-Tenant Isolation (`X-Merchant-Id`)**
   - **Problem:** Users can belong to multiple businesses with different roles (`OWNER` in one, `ADMIN` in another), and one tenant must never read or mutate another tenant's billing records.
   - **Solution:** `checkTenant` verifies an active `Membership` for `X-Merchant-Id` on every merchant route, attaches the verified `merchantRole`, and scopes all Prisma queries and unique invoice numbers (`PREFIX-YYYY-NNNN`) by `merchantId`.

2. **Exact Decimal Money & Immutable Invoice Snapshots**
   - **Problem:** Floating-point math introduces rounding drift on VAT calculations, and later edits to a customer profile or plan price can corrupt historical tax invoices.
   - **Solution:** Every monetary column uses `Decimal(14, 2)` with `Prisma.Decimal` arithmetic. At issue time, invoices copy customer billing fields (`billTo*`), VAT rate, and plan pricing so issued invoices remain immutable audit documents.

3. **Dual-Path Idempotent Stripe Settlement (Signed Webhooks + Session Verification)**
   - **Problem:** Relying only on browser redirects misses closed tabs, while relying only on webhooks leaves the payment success screen waiting on `PENDING` if webhook delivery lags.
   - **Solution:** Both `POST /api/v1/webhooks/stripe` (raw-body HMAC signature verification + unique `WebhookEvent` deduplication) and `POST /api/v1/pay/verify-session` (direct server-to-Stripe `checkout.sessions.retrieve` verification) converge on the same transactional `PENDING -> SUCCEEDED` settlement, updating `amountPaid`, marking the invoice `PAID`, reactivating `PAST_DUE` subscriptions, and awaiting SMTP receipt delivery before the serverless function exits.

4. **Per-Merchant Simulation Clock & Billing Engine**
   - **Problem:** Reviewers cannot wait 14 days for a trial to end or 30 days for a monthly renewal and overdue transition during a live demonstration.
   - **Solution:** Sandbox merchants own an isolated `SystemClock` (`getNow(merchantId)`). Advancing the clock in `/settings/simulation` runs the exact same transactional renewal, trial-conversion, scheduled plan-change, and overdue-marking logic used by the `pg-boss` worker.

5. **Zero-Migration Live Dashboard Alert Feed**
   - **Problem:** Background notification fan-out tables go stale when the simulation clock jumps forward.
   - **Solution:** `GET /api/v1/notifications` computes live alerts in parallel from indexed `Invoice` (overdue and due within 5 days), `Subscription` (trials ending and renewals approaching), `Invitation` (pending team invites for `OWNER`), and `ActivityLog` tables relative to the merchant's current `getNow(merchantId)`.

---

## 5. AI Feature Specification (Ledgerly AI)

All AI backend logic is isolated inside `src/LedgerlyAI/` and supports **English**, **Bangla**, and **Banglish** (Bengali written in Latin script), matching the language of each question automatically. Responses use plain, natural explanations with automatic emoji stripping and clickable dashboard source links.

- **Authenticated Merchant Assistant (`POST /api/v1/ai/chat`)**
  - **Read-Only by Construction:** Exposes **21 `GET`-only function declarations** (analytics, MRR trend, churn, renewals, invoices, payments, subscriptions, customers, products, plans, activity logs, merchant settings, team members, and simulation clock). No `POST`, `PATCH`, or `DELETE` tool exists.
  - **Middleware-Enforced RBAC:** `LedgerlyAI` never queries Prisma directly and never asks the LLM to enforce permissions. Every tool call makes an internal `GET` request forwarding the caller's real `Cookie` / `Authorization` and `X-Merchant-Id` headers through Express `auth() -> checkTenant -> checkRole()`. If an `ADMIN` asks for owner-only settings or team data, Express returns `403 INSUFFICIENT_ROLE` and the assistant explains that owner access is required.
- **Multimodal Speech-to-Text (`POST /api/v1/ai/transcribe`)**
  - Accepts short base64 WebM/OGG/MP4 voice recordings (up to `6MB` route-scoped limit) and transcribes spoken Bangla, English, or Banglish directly into text with `temperature: 0.0`.
- **Token-Efficient Public Landing FAQ (`POST /api/v1/ai/public-chat`)**
  - Operates with zero authentication, zero database access, and zero tool declarations (`16KB` body cap, `15 req/min` IP rate limit).
  - **Tier 0 (`0` Gemini tokens):** Instant trilingual answers from `public-faq-kb.json` for starter prompts and high-confidence FAQ matches.
  - **Tier 1 (`~300` input tokens, `260` output token cap):** Slices only the top 4 keyword-scored FAQs into plain bullet text for `gemini-2.5-flash-lite`.

### Ledgerly AI Architecture Diagram

[![Ledgerly AI Architecture](files/LedgerlyAI.png)](files/LedgerlyAI.png)

Editable draw.io source: [files/LedgerlyAI.drawio](files/LedgerlyAI.drawio) (open at [app.diagrams.net](https://app.diagrams.net)).

---

## 6. Database Schema (ER Diagram)

The PostgreSQL schema is organized into 7 modular `.prisma` files containing **18 models** across 6 domains: Identity (`User`, `RefreshToken`), Tenancy (`Merchant`, `Membership`, `Invitation`, `SystemClock`), Catalog & Customers (`Product`, `Plan`, `Customer`), Subscriptions (`Subscription`, `SubscriptionEvent`), Invoicing (`Invoice`, `InvoiceLineItem`), and Payments & Audit (`Payment`, `PaymentGatewayConfig`, `WebhookEvent`, `Notification`, `ActivityLog`).

[![Ledgerly Entity Relationship Diagram](files/DatabaseSchema.png)](files/DatabaseSchema.png)

Editable draw.io source: [files/DatabaseSchema.drawio](files/DatabaseSchema.drawio) (open at [app.diagrams.net](https://app.diagrams.net)).

---

## 7. Folder Structure

```text
SBM-SubscriptionBillingManagement-B/
├── api/
│   └── index.js                      # Vercel serverless entry (re-exports dist/app.js)
├── files/
│   ├── DatabaseSchema.drawio         # Editable draw.io ER diagram
│   ├── DatabaseSchema.png            # Rendered ER diagram
│   ├── DatabaseSchema.svg
│   ├── LedgerlyAI.drawio             # Editable draw.io AI architecture diagram
│   ├── LedgerlyAI.png                # Rendered AI architecture diagram
│   └── LedgerlyAI.svg
├── prisma/
│   ├── migrations/                   # SQL migration history
│   ├── schema/                       # Modular Prisma 7 schema (18 models)
│   │   ├── catalog.prisma            # Product, Plan
│   │   ├── customer.prisma           # Customer
│   │   ├── enums.prisma              # Roles, billing intervals, lifecycle & payment enums
│   │   ├── invoice.prisma            # Invoice, InvoiceLineItem
│   │   ├── merchant.prisma           # Merchant, Membership, Invitation
│   │   ├── payment.prisma            # Payment, PaymentGatewayConfig, WebhookEvent
│   │   ├── schema.prisma             # Generator & PostgreSQL datasource
│   │   ├── subscription.prisma       # Subscription, SubscriptionEvent
│   │   ├── system.prisma             # Notification, ActivityLog, SystemClock
│   │   └── user.prisma               # User, RefreshToken
│   └── seed.ts                       # Practical Bangladeshi business & role seeder
├── src/
│   ├── LedgerlyAI/                   # Read-only Gemini assistant, STT & public FAQ module
│   │   ├── ai.controller.ts
│   │   ├── ai.interface.ts
│   │   ├── ai.prompt.ts
│   │   ├── ai.public.ts
│   │   ├── ai.route.ts
│   │   ├── ai.service.ts
│   │   ├── ai.tools.ts               # 21 strict GET-only tool declarations & dispatcher
│   │   ├── ai.validation.ts
│   │   └── public-faq-kb.json        # Trilingual zero-token FAQ knowledge base
│   ├── app/
│   │   ├── config/
│   │   │   └── index.ts              # Validated env loader (JWT, SMTP, Stripe test guard, Gemini)
│   │   ├── docs/
│   │   │   └── openapi.ts            # OpenAPI 3.1 specification (61 operations)
│   │   ├── errors/
│   │   │   └── AppError.ts
│   │   ├── lib/                      # Prisma adapter, Google OAuth, Nodemailer, Blob storage
│   │   ├── middleware/               # checkAuth, checkTenant, checkRole, validateRequest, errors
│   │   ├── module/                   # Feature modules (route, validation, controller, service, interface)
│   │   │   ├── activity/             # Append-only audit log
│   │   │   ├── analytics/            # MRR, churn, revenue summary, upcoming renewals
│   │   │   ├── auth/                 # Register, login, Google sign-in, me, refresh, logout
│   │   │   ├── billing/              # Renewal/overdue processor & sandbox simulation endpoints
│   │   │   ├── customer/             # Customer CRUD & search
│   │   │   ├── gateway/              # Stripe Checkout adapter & currency minor-unit conversion
│   │   │   ├── invoice/              # Invoice lifecycle & A4 PDF builder
│   │   │   ├── member/               # Team members & email invitations
│   │   │   ├── merchant/             # Workspace onboarding & merchant settings
│   │   │   ├── notification/         # Transactional email records & live dashboard alert feed
│   │   │   ├── pay/                  # Public pay page, checkout start, PDF, and session verification
│   │   │   ├── payment/              # Manual payments, pay-links & idempotent Stripe settlement
│   │   │   ├── plan/                 # Billing plans & archiving
│   │   │   ├── product/              # Product catalog
│   │   │   ├── subscription/         # Trial, pause, resume, plan change & cancellation lifecycle
│   │   │   └── webhook/              # Raw-body signed Stripe webhook receiver
│   │   └── utils/                    # Decimal money, timezone/anchor-day clock, JWT, cookies, pagination
│   ├── app.ts                        # Express 5 pipeline & route mounting
│   ├── server.ts                     # HTTP server bootstrap
│   └── worker.ts                     # pg-boss background billing worker
├── tests/
│   ├── helpers/                      # Test server & fixture helpers
│   ├── integration/                  # Isolated PostgreSQL integration test suites
│   └── unit/                         # Fast database-free unit tests
├── .env.example
├── package.json
├── prisma.config.ts
├── tsconfig.json
├── tsup.config.ts
├── vercel.json
└── vitest.config.ts
```

---

## 8. Local Setup & Commands

```bash
npm install
cp .env.example .env      # configure DATABASE_URL, JWT_ACCESS_SECRET, STRIPE_*, SMTP_*, GEMINI_API_KEY
npm run db:deploy         # apply Prisma migrations
npx tsx prisma/seed.ts    # optional: seed Bangladeshi demo businesses & role accounts
npm run dev               # start API on http://localhost:5000 (Scalar docs at /docs)
```

| Script | Description |
| --- | --- |
| `npm run dev` | Run Express API in watch mode (`http://localhost:5000`) |
| `npm run worker:dev` | Run `pg-boss` recurring billing worker in watch mode |
| `npm run build` | Generate Prisma Client and bundle ESM output into `dist/` |
| `npm run typecheck` | Type-check `src/` and `tests/` with TypeScript |
| `npm run test:unit` | Run unit tests (no database required) |
| `npm run test:integration` | Run integration tests against `TEST_DATABASE_URL` |
