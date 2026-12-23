# Subscription Billing Platform — System Design Document

Dec 19, 2026 · @Mahib

## 1. Project overview

The platform lets a SaaS business define plans, put customers on subscriptions, bill them every cycle, collect payment and see its recurring revenue, all from one system.

**Problem.** SaaS businesses struggle to manage recurring payments, subscription changes and billing cycles. Teams track renewals in spreadsheets, send invoices by hand and cannot see monthly recurring revenue (MRR) or churn without manual work.

**USP.** Complete subscription lifecycle management with recurring revenue visibility and automated renewal workflows.

**Target users.** Software and SaaS companies, and service partners or resellers of large vendors (Microsoft, Oracle) that bill their own clients on a recurring basis. The first market is Bangladeshi businesses, so BDT pricing and local payment methods are supported from day one.

**Tenancy terms used in this document**

- **Merchant**: a business that uses the platform (our customer, one tenant).
- **Customer**: a merchant’s own customer who is billed.
- **User**: a person who logs in to manage a merchant.

**User roles**

| Role | Can do |
| --- | --- |
| Owner | Everything, including merchant settings, gateways and team members |
| Admin +Finance | Manage plans, customers, subscriptions and invoices |
|  | View and record payments, issue credit notes, view revenue analytics |
| Platform Admin | Internal role for operating the platform across merchants |

## 2. Scope

The MVP covers the path from a plan to a paid invoice and the dashboard that shows it; the remaining key features follow in phase 2.

| Key feature | What it covers | Release |
| --- | --- | --- |
| Subscription plans | Products, plans with price, currency (BDT, USD), billing interval (monthly, quarterly, yearly), trial days, setup fee | MVP |
| Customer subscriptions | Create, view, pause, resume and cancel subscriptions; cancel now or at period end | MVP |
| Billing cycles | Period start and end per subscription; billing job that advances periods; simulation clock for demos | MVP |
| Invoices | Auto-generated invoices with line items, VAT, sequential numbers, PDF and email | MVP |
| Payment integration | One gateway (SSLCommerz sandbox: cards, bKash, Nagad) plus manual payments (bank transfer, cash, cheque) | MVP |
| Subscription dashboard | MRR, active subscriptions, new and cancelled this month, upcoming renewals, overdue invoices | MVP |
| Renewal management | Renewal reminders, failed-payment retries (dunning), grace period, auto-cancel | Phase 2 |
| Payment history | Full payment ledger per customer and subscription, refunds, credit notes | Phase 2 (basic list in MVP) |
| Revenue analytics | MRR trend, churn rate, ARPU, revenue by plan, LTV | Phase 2 |

**Out of scope for the MVP:** proration on plan changes, coupons, usage-based billing, a customer self-service portal, public API and outbound webhooks for merchants. The data model leaves room for each.

## 3. System architecture

The platform is a modular monolith: one Express API with clear modules, one background worker and one PostgreSQL database, which keeps the MVP simple to build and deploy.

*Diagram: One API and one worker share a single PostgreSQL database (system architecture · web app, API modules, worker, data stores)*

+ Merchant team · Owner, Admin, Finance
+ Customer · pays via emailed link
+ Payment gateway · SSLCommerz sandbox
+ Next.js web app · dashboard, admin screens, hosted pay page
+ Express API (modular monolith, TypeScript + Prisma)
  + Auth and teams · JWT, roles, invitations
  + Catalog · products and plans
  + Subscriptions · lifecycle and state changes
  + Invoices · numbering, VAT, PDF
  + Payments and webhooks · gateway adapters, IPN
  + Analytics · MRR, churn, renewals
+ Object storage · invoice PDFs
+ PostgreSQL · all merchants
+ Worker · billing, reminders
+ Email (SMTP) · invoices, receipts
+ Merchant team → Next.js web app
+ Customer → Next.js web app
+ Next.js web app → Express API (modular monolith, TypeScript + Prisma): REST /api/v1
+ Express API (modular monolith, TypeScript + Prisma) → Payment gateway: payment session
+ Payment gateway → Express API (modular monolith, TypeScript + Prisma): callback
+ Express API (modular monolith, TypeScript + Prisma) → Object storage
+ Express API (modular monolith, TypeScript + Prisma) → PostgreSQL
+ Worker → PostgreSQL
+ Worker → Email (SMTP)

Browsers and the gateway talk only to the API; the worker runs scheduled billing and email jobs against the same database, so there is one source of truth.

| Layer | Technology |
| --- | --- |
| Frontend | Next.js (App Router), TypeScript, Tailwind, TanStack Query |
| API | Express.js, TypeScript, Zod validation |
| ORM and database | Prisma, PostgreSQL |
| Background jobs | pg-boss (job queue stored in PostgreSQL, no Redis needed) |
| Files | S3-compatible storage (MinIO on the VPS) |
| PDF | HTML template rendered to PDF (Puppeteer or react-pdf) |
| Email | Nodemailer over SMTP |

**Code organization inside each module:** route → auth and tenant middleware → controller → service (business rules) → repository (Prisma). Modules call each other through service functions, never through each other’s tables.

## 4. Subscription lifecycle and billing engine

A single billing service owns every status change and every invoice, and a daily worker job drives renewals, so billing behaves the same whether a demo clock or the real date is used.

*Diagram: A subscription stays Active only while its invoices get paid (subscription states and transitions)*

+ Trialing
+ Active
+ Canceled
+ Paused
+ Past due
+ ○ → Trialing
+ Trialing → Active: trial ends, paid
+ Active → Active: period renews, invoice paid
+ Active → Canceled: cancel
+ Active → Past due: invoice overdue
+ Past due → Active: payment received
+ Past due → Canceled: grace period over
+ Active ↔ Paused: pause / resume

A new subscription starts in Trialing when the plan has trial days and goes straight to Active (with a first invoice) when it does not; every change is written to SubscriptionEvent.

### 4.1 Billing job

The worker runs every hour (and on demand in simulation) and processes each merchant’s due subscriptions in batches.

1. Read `now` from SystemClock in simulation mode, otherwise the real time.
2. Select subscriptions with `status IN (TRIALING, ACTIVE)` and `nextBillingAt <= now`, locking each row (`FOR UPDATE SKIP LOCKED`).
3. If `cancelAtPeriodEnd` is set, move the subscription to Canceled and stop.
4. Create the invoice for the next period with its line items and VAT; the unique key `(subscriptionId, periodStart)` blocks duplicates.
5. Move `currentPeriodStart`, `currentPeriodEnd` and `nextBillingAt` forward by the plan interval.
6. Queue the invoice email with a pay link; leave the invoice OPEN with a due date (default 7 days).
7. Commit; steps 3 to 6 run in one database transaction per subscription.

A second job marks OPEN invoices past their due date as OVERDUE and moves their subscriptions to Past due.

### 4.2 Date rules

- Periods are computed with date-fns in the merchant’s timezone (Asia/Dhaka by default).
- A monthly plan that starts on the 31st bills on the last day of shorter months, then returns to the 31st.
- Pausing stops billing; resuming starts a new period from the resume date.

### 4.3 Simulation clock

`POST /simulation/clock` with `{ "advanceDays": 30 }` moves the merchant’s simulated date forward and runs the billing job, so a full month of renewals, invoices and overdue changes can be shown in a few seconds. It is enabled only for sandbox merchants.

### 4.4 Renewal management (phase 2)

| Day relative to due date | Action |
| --- | --- |
| −3 | Renewal reminder email |
| 0 | Invoice due; pay-link reminder |
| +1 | Overdue notice; subscription to Past due |
| +3 | Second reminder |
| +7 | Final notice |
| +10 | Grace period over; subscription to Canceled (or Paused, per merchant setting) |

The schedule is a merchant setting; the days shown are defaults.

## 5. Database design

Every business table carries `merchantId`, so one PostgreSQL database serves all merchants with strict row-level separation. Money is stored as `Decimal(14,2)` with an ISO currency code; soft deletes use `deletedAt`.

### 5.1 Entities

| Table | Purpose | Key fields |
| --- | --- | --- |
| Merchant | A business using the platform (tenant) | name, slug, defaultCurrency, timezone, vatRate, invoicePrefix |
| User | A person who logs in | email, passwordHash, name |
| Membership | Links a User to a Merchant with a role | userId, merchantId, role |
| Product | What the merchant sells | name, description, isActive |
| Plan | A price for a product | productId, name, amount, currency, interval, intervalCount, trialDays, setupFee, isActive |
| Customer | The merchant’s customer | name, email, phone, company, billingAddress, vatNumber |
| Subscription | A customer on a plan | customerId, planId, status, startDate, trialEnd, currentPeriodStart, currentPeriodEnd, cancelAtPeriodEnd, canceledAt, nextBillingAt |
| SubscriptionEvent | History of lifecycle changes | subscriptionId, type, fromStatus, toStatus, occurredAt, meta |
| Invoice | A bill for one period | subscriptionId, customerId, number, status, periodStart, periodEnd, subtotal, vatAmount, total, amountPaid, dueDate, issuedAt, paidAt |
| InvoiceLineItem | One charge on an invoice | invoiceId, description, quantity, unitAmount, amount |
| Payment | Money received against an invoice | invoiceId, amount, currency, method, gateway, gatewayTxnId, status, paidAt |
| PaymentGatewayConfig | A merchant’s gateway credentials | merchantId, gateway, storeId, encryptedSecret, isSandbox |
| WebhookEvent | Inbound gateway callbacks, stored once | gateway, eventId (unique), payload, processedAt |
| Notification | Emails and in-app messages sent | type, recipient, relatedEntity, status, sentAt |
| ActivityLog | Who did what and when | actorUserId, action, entityType, entityId, before, after |
| SystemClock | Simulated “now” per merchant for demos | merchantId, simulatedNow |

### 5.2 Relationships

- A Merchant has many Memberships, Products, Customers, Subscriptions, Invoices and Payments.
- A User belongs to one or more Merchants through Membership.
- A Product has many Plans.
- A Customer has many Subscriptions; a Subscription belongs to one Plan.
- A Subscription has many Invoices and many SubscriptionEvents.
- An Invoice has many InvoiceLineItems and many Payments (partial payments allowed).
- ActivityLog references any record through `entityType` and `entityId`.

### 5.3 Entity relationship structure

```
Merchant
 ├──< Membership >── User
 ├──< Product
 │      └──< Plan
 ├──< Customer
 │      └──< Subscription >── Plan
 │             ├──< SubscriptionEvent
 │             └──< Invoice
 │                    ├──< InvoiceLineItem
 │                    └──< Payment
 ├──< PaymentGatewayConfig
 ├──< Notification
 ├──< ActivityLog
 └─── SystemClock (1:1)
```

### 5.4 Enums

| Enum | Values |
| --- | --- |
| Role | OWNER, ADMIN, FINANCE, VIEWER |
| BillingInterval | DAY, WEEK, MONTH, YEAR (with intervalCount, e.g. 3 MONTH = quarterly) |
| SubscriptionStatus | TRIALING, ACTIVE, PAST\_DUE, PAUSED, CANCELED, EXPIRED |
| InvoiceStatus | DRAFT, OPEN, PAID, PARTIALLY\_PAID, OVERDUE, VOID |
| PaymentMethod | CARD, BKASH, NAGAD, BANK\_TRANSFER, CASH, CHEQUE |
| PaymentStatus | PENDING, SUCCEEDED, FAILED, REFUNDED |

Indexes: `(merchantId, status, nextBillingAt)` on Subscription for the billing job; `(merchantId, number)` unique on Invoice; `(gateway, eventId)` unique on WebhookEvent.

## 6. Backend API design

All routes live under `/api/v1`. Authenticated routes read the merchant from the `X-Merchant-Id` header and check the user’s membership; the merchant is never taken from the request body. List endpoints accept `page`, `limit`, `status`, `search` and date filters.

| Area | Method | Endpoint | Purpose |
| --- | --- | --- | --- |
| Auth | POST | /auth/signup | Create a user and their first merchant |
| Auth | POST | /auth/login | Return access token (15 min) and refresh token |
| Auth | POST | /auth/refresh | Issue a new access token |
| Auth | POST | /auth/logout | Revoke the refresh token |
| Merchant | GET / PATCH | /merchant | View or update merchant settings (currency, VAT, invoice prefix) |
| Team | GET / POST | /members | List members or invite a member by email |
| Team | PATCH / DELETE | /members/:id | Change role or remove a member |
| Products | GET / POST | /products | List or create products |
| Products | GET / PATCH / DELETE | /products/:id | View, update or archive a product |
| Plans | GET / POST | /plans | List or create plans |
| Plans | GET / PATCH | /plans/:id | View or update a plan (price changes apply to new subscriptions only) |
| Plans | POST | /plans/:id/archive | Stop selling a plan; existing subscriptions continue |
| Customers | GET / POST | /customers | List or create customers |
| Customers | GET / PATCH | /customers/:id | View or update a customer |
| Customers | GET | /customers/:id/subscriptions | A customer’s subscriptions |
| Subscriptions | GET / POST | /subscriptions | List or create subscriptions |
| Subscriptions | GET | /subscriptions/:id | Subscription details with events and invoices |
| Subscriptions | POST | /subscriptions/:id/cancel | Cancel now or at period end |
| Subscriptions | POST | /subscriptions/:id/pause | Pause billing |
| Subscriptions | POST | /subscriptions/:id/resume | Resume a paused subscription |
| Subscriptions | POST | /subscriptions/:id/change-plan | Switch plan from the next period (phase 2: proration) |
| Invoices | GET | /invoices | List invoices |
| Invoices | GET | /invoices/:id | Invoice details |
| Invoices | GET | /invoices/:id/pdf | Download the invoice PDF |
| Invoices | POST | /invoices/:id/send | Email the invoice to the customer |
| Invoices | POST | /invoices/:id/void | Void an open invoice |
| Invoices | POST | /invoices/:id/pay-link | Create a gateway payment session |
| Payments | GET | /payments | Payment history with filters |
| Payments | POST | /invoices/:id/payments | Record a manual payment |
| Gateways | GET / PUT | /gateways/:gateway | View or save gateway credentials |
| Webhooks | POST | /webhooks/:gateway | Receive gateway callbacks (public, signature-verified) |
| Analytics | GET | /analytics/summary | MRR, active subscriptions, renewals due, overdue total |
| Analytics | GET | /analytics/mrr | MRR over time |
| Analytics | GET | /analytics/churn | Cancellations and churn rate by month |
| Simulation | GET / POST | /simulation/clock | Read the simulated date or move it forward |
| Simulation | POST | /simulation/run-billing | Run the billing job now for this merchant |
| Activity | GET | /activity | Activity log |

Errors use one shape: `{ "success": false, "error": { "code": "PLAN_INACTIVE", "message": "..." } }` with 400, 401, 403, 404, 409 or 422 status codes.

## 7. API request and response examples

The examples follow one merchant from creating a plan to getting paid. Amounts are returned as strings to avoid floating-point errors.

### 7.1 Create a plan

`POST /api/v1/plans`

```json
{
  "productId": "prd_01",
  "name": "Pro Monthly",
  "amount": 2500,
  "currency": "BDT",
  "interval": "MONTH",
  "intervalCount": 1,
  "trialDays": 14,
  "setupFee": 0
}
```

Response `201 Created`

```json
{
  "success": true,
  "data": {
    "id": "pln_01",
    "name": "Pro Monthly",
    "amount": "2500.00",
    "currency": "BDT",
    "interval": "MONTH",
    "intervalCount": 1,
    "trialDays": 14,
    "isActive": true
  }
}
```

### 7.2 Create a subscription

`POST /api/v1/subscriptions`

```json
{
  "customerId": "cus_01",
  "planId": "pln_01",
  "startDate": "2026-12-20",
  "skipTrial": false
}
```

Response `201 Created`

```json
{
  "success": true,
  "data": {
    "id": "sub_01",
    "status": "TRIALING",
    "trialEnd": "2027-01-03T00:00:00.000Z",
    "currentPeriodStart": "2026-12-20T00:00:00.000Z",
    "currentPeriodEnd": "2027-01-03T00:00:00.000Z",
    "nextBillingAt": "2027-01-03T00:00:00.000Z",
    "cancelAtPeriodEnd": false
  }
}
```

### 7.3 Invoice created by the billing job

`GET /api/v1/invoices/inv_01`

```json
{
  "success": true,
  "data": {
    "id": "inv_01",
    "number": "ACME-2027-0001",
    "status": "OPEN",
    "subscriptionId": "sub_01",
    "periodStart": "2027-01-03T00:00:00.000Z",
    "periodEnd": "2027-02-03T00:00:00.000Z",
    "lineItems": [
      { "description": "Pro Monthly (Jan 3 – Feb 3)", "quantity": 1, "unitAmount": "2500.00", "amount": "2500.00" }
    ],
    "subtotal": "2500.00",
    "vatAmount": "375.00",
    "total": "2875.00",
    "amountPaid": "0.00",
    "dueDate": "2027-01-10T00:00:00.000Z"
  }
}
```

### 7.4 Record a manual payment

`POST /api/v1/invoices/inv_01/payments`

```json
{
  "amount": 2875,
  "method": "BANK_TRANSFER",
  "reference": "TXN-20270105-001",
  "paidAt": "2027-01-05"
}
```

Response `201 Created`

```json
{
  "success": true,
  "data": {
    "payment": { "id": "pay_01", "amount": "2875.00", "status": "SUCCEEDED" },
    "invoice": { "id": "inv_01", "status": "PAID", "amountPaid": "2875.00" },
    "subscription": { "id": "sub_01", "status": "ACTIVE" }
  }
}
```

### 7.5 Dashboard summary

`GET /api/v1/analytics/summary`

```json
{
  "success": true,
  "data": {
    "currency": "BDT",
    "mrr": "182500.00",
    "activeSubscriptions": 73,
    "trialing": 9,
    "pastDue": 4,
    "newThisMonth": 11,
    "canceledThisMonth": 2,
    "renewalsNext30Days": 41,
    "overdueAmount": "11500.00"
  }
}
```

The VAT line in 7.3 assumes a 15% merchant VAT rate; the figures in 7.5 are sample data.

## 8. Payment integration

Payments run through a gateway adapter interface, so the MVP ships with one real gateway and a manual method, and more gateways plug in later without touching billing logic.

```ts
interface PaymentGateway {
  createPaymentSession(invoice: Invoice, customer: Customer): Promise<{ redirectUrl: string; sessionId: string }>;
  verifyCallback(payload: unknown, headers: Record<string, string>): Promise<GatewayResult>;
  refund?(payment: Payment, amount: Decimal): Promise<GatewayResult>;
}
```

| Adapter | Methods covered | Release |
| --- | --- | --- |
| ManualGateway | Bank transfer, cash, cheque (recorded by Finance) | MVP |
| SSLCommerzGateway | Cards, bKash, Nagad, internet banking (hosted checkout) | MVP (sandbox) |
| bKash direct / tokenized | Saved-wallet charging for automatic renewals | Phase 3 |
| Stripe | International merchants | Phase 3 |

**Payment flow (pay link)**

1. The billing job creates an OPEN invoice and emails the customer a pay link.
2. The customer opens the link; the backend calls `createPaymentSession` and redirects to the gateway’s hosted page.
3. The gateway sends a callback (IPN) to `POST /webhooks/sslcommerz`.
4. The backend verifies the signature, then calls the gateway’s validation API before trusting the result.
5. In one transaction it inserts the `WebhookEvent` (unique `eventId`), creates the `Payment`, marks the invoice PAID and sets the subscription ACTIVE.
6. A receipt email is queued.

**Rules that keep money correct**

- **Idempotency:** a repeated callback hits the unique `(gateway, eventId)` index and is ignored. Client calls that create payments accept an `Idempotency-Key` header.
- **Server-side truth:** the amount and currency are read from the stored invoice, never from the browser redirect.
- **Reconciliation:** a nightly job queries the gateway for sessions still PENDING after 24 hours and settles or fails them.
- **Auto-renewal reality:** local wallets do not support card-style automatic charging in the MVP, so renewals work as invoice + pay link + reminders. Saved-wallet charging is a phase 3 item.

## 9. Security and multi-tenancy

Tenant isolation is enforced in middleware and in the data layer, so a missing filter in one query cannot leak another merchant’s data.

| Area | Design |
| --- | --- |
| Tenant resolution | `X-Merchant-Id` header; middleware loads the Membership for (user, merchant) and rejects with 403 if none |
| Query scoping | A Prisma client extension injects `merchantId` into every `where`, `create` and `update` on tenant tables |
| Authentication | bcrypt password hashes; JWT access token 15 minutes; rotating refresh token 30 days, stored hashed, in an httpOnly cookie |
| Authorization | Role checks per route (`requireRole('ADMIN')`); Finance-only actions for payments and voids |
| Team access | Members join by email invitation; open signup creates a new merchant only |
| Secrets | Gateway credentials encrypted with AES-256-GCM; key in environment, never in the database |
| Webhooks | Signature or hash verification plus gateway validation API; public route rate-limited |
| Input | Zod schemas on every request body and query |
| Abuse | Rate limits on auth routes (e.g. 5 logins per minute per IP); helmet and strict CORS |
| Audit | ActivityLog on every create, update, cancel, void and manual payment, with before and after values |
| Money | Decimal arithmetic only; invoices are immutable once OPEN (corrections by void or credit note) |

## 10. Deployment and non-functional requirements

The whole system runs as three processes (web, API, worker) plus PostgreSQL on one VPS for the MVP, deployed with Docker Compose and GitHub Actions.

| Item | Choice |
| --- | --- |
| Hosting | A local Bangladeshi VPS (data stays in-country); Neon Postgres acceptable for development |
| Containers | Docker Compose: `web` (Next.js), `api` (Express), `worker` (billing and email jobs), `postgres`, `minio` (invoice PDFs) |
| CI/CD | GitHub Actions: lint, type-check, tests, Prisma migrate, build images, deploy over SSH |
| Reverse proxy | Nginx or Caddy with HTTPS (Let’s Encrypt) |
| Email | SMTP to start; Resend or Amazon SES when volume grows |
| Backups | Nightly `pg_dump` to off-server storage, 14-day retention; restore tested monthly |
| Monitoring | Health endpoint, structured logs (pino), error tracking (Sentry), job failure alerts |

| Requirement | Target |
| --- | --- |
| API response time | p95 under 300 ms for list and detail endpoints |
| Billing accuracy | Zero duplicate invoices or charges per period (enforced by unique constraints) |
| Billing job | Processes 10,000 due subscriptions in under 5 minutes |
| Availability | 99.5% monthly for the MVP |
| Data retention | Invoices and payments kept at least 6 years for tax records |
| Testing | Unit tests on billing date math and state changes; integration tests on the billing job with the simulation clock |

The 6-year retention figure is an assumption to confirm against current Bangladeshi VAT rules.

## 11. Roadmap

The MVP is done when one merchant can create a plan, subscribe a customer, have the billing job invoice them on the simulated renewal date, collect payment and see it on the dashboard.

1. **Phase 1: MVP**
   - Auth, merchants, team roles
   - Products and plans
   - Customers and subscriptions (trial, cancel, pause, resume)
   - Billing worker with simulation clock
   - Invoices with PDF and email
   - Manual payments plus SSLCommerz sandbox
   - Subscription dashboard
2. **Phase 2: Renewal management and analytics**
   - Renewal reminders and dunning (retries, grace period, auto-cancel)
   - Full payment history, refunds, credit notes
   - Revenue analytics: MRR trend, churn, ARPU, revenue by plan
   - Plan changes with proration, coupons
3. **Phase 3: Platform**
   - Customer self-service portal (view invoices, pay, cancel)
   - Public API keys and outbound webhooks for merchants
   - Saved-wallet automatic charging, Stripe for international merchants
   - Reseller mode: partners billing their own clients
   - AI assistant for questions such as “which customers are past due?”

**Open questions**

- Pricing of the platform itself (flat monthly fee or a share of billed revenue).
- Whether the MVP needs live SSLCommerz or the sandbox is enough for launch.
- VAT invoice format required by target merchants.

## 12. Team plan (6 developers)

Each developer owns one module end to end (database tables, API, screens and tests), so work runs in parallel with few hand-offs; Developer 1 owns the shared foundation and Developer 6 the app shell and dashboard.

| Developer | Owns | MVP deliverables | Tables owned | Depends on |
| --- | --- | --- | --- | --- |
| Dev 1: Platform lead | Repo, auth, tenancy, DevOps | Monorepo setup, Docker Compose, CI/CD, Prisma schema reviews and migrations, signup/login/refresh, tenant middleware and Prisma extension, team members and invitations, roles, activity log, security hardening | Merchant, User, Membership, ActivityLog | None (starts first) |
| Dev 2: Catalog and customers | Products, plans, customers | Product and plan APIs and screens, customer APIs and screens, customer detail page with subscription list, subscription create/cancel screens | Product, Plan, Customer | Dev 1 (auth), Dev 6 (UI kit) |
| Dev 3: Billing engine | Subscriptions and renewals | Subscription APIs and state machine, SubscriptionEvent history, billing worker (pg-boss), date rules, overdue job, simulation clock, billing tests | Subscription, SubscriptionEvent, SystemClock | Dev 2 (plans), Dev 4 (invoice service) |
| Dev 4: Invoicing | Invoices, PDF, email | Invoice service used by the billing job, numbering and VAT, line items, PDF generation, object storage, email templates and sending, invoice list/detail, send and void | Invoice, InvoiceLineItem, Notification | Dev 1 (merchant settings) |
| Dev 5: Payments | Gateways and payment history | Gateway adapter interface, manual payments, SSLCommerz sandbox, webhook handling with idempotency, reconciliation job, hosted pay page, payment history screen, gateway settings | Payment, PaymentGatewayConfig, WebhookEvent | Dev 4 (invoices) |
| Dev 6: Frontend lead and analytics | App shell, dashboard | Next.js setup, layout and navigation, shared UI components and API client, auth pages, merchant settings page, analytics endpoints (summary, MRR, churn), subscription dashboard | None (reads all) | Dev 1 (auth), all modules for dashboard data |

### 12.1 Six-week schedule

| Week | Dev 1 | Dev 2 | Dev 3 | Dev 4 | Dev 5 | Dev 6 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Repo, Docker, base schema, auth | Draft Product/Plan/Customer schema and API contract | Draft Subscription schema, state machine design | Draft Invoice schema, numbering design | Adapter interface, SSLCommerz sandbox account | Next.js shell, auth pages, UI kit |
| 2 | Tenant middleware, members and invitations | Product and plan API + screens | Subscription create, cancel, pause, resume API | Invoice service and VAT calculation | Manual payment API, invoice status updates | Layout, tables, forms, API client |
| 3 | CI/CD to staging, activity log | Customer API + screens | Billing worker and date rules | PDF generation, object storage | SSLCommerz checkout and webhook | Analytics summary endpoint, dashboard v1 |
| 4 | Rate limits, secret encryption, reviews | Subscription screens on customer page | Overdue job, simulation clock | Invoice emails, list/detail, send, void | Hosted pay page, payment history | MRR and churn endpoints and charts, settings page |
| 5 | Integration support, seed data | End-to-end flow fixes | Billing test suite with simulated months | End-to-end flow fixes | Reconciliation job, idempotency tests | End-to-end flow fixes, polish |
| 6 | Production deploy, backups, monitoring | Bug fixes | Bug fixes | Bug fixes | Bug fixes | Demo script and bug fixes |

### 12.2 Working rules

- **Schema:** each developer writes the Prisma models for their own tables; Dev 1 reviews and merges every migration to avoid conflicts.
- **API contracts first:** in week 1 every module publishes its request and response types as Zod schemas in a shared package, so frontend and backend can build in parallel.
- **Hand-off points:** Dev 3 calls Dev 4’s `createInvoiceForPeriod()`; Dev 5 calls Dev 4’s `applyPayment()`; Dev 6 reads data only through the analytics endpoints.
- **Git:** one branch per feature, pull requests reviewed by one other developer, `main` always deployable to staging.
- **Definition of done:** API with validation and tests, screen wired to the API, activity log entries where needed, demo-able on staging.
- **MVP demo (end of week 5):** create a plan, subscribe a customer, advance the simulation clock, see the invoice emailed, pay it in the SSLCommerz sandbox, and watch MRR update on the dashboard.
