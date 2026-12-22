# Subscription Billing Platform: backend API

A multi-tenant subscription billing API. A business (a **merchant**) defines its products and plans, puts its customers on subscriptions, and the system invoices them every billing cycle, collects payment and reports recurring revenue.

The first market is Bangladesh: prices are in BDT, time is in Asia/Dhaka, invoices carry VAT, and payments go through SSLCommerz (cards, bKash, Nagad) or are recorded by hand (bank transfer, cash, cheque).

This repository is the backend only. The frontend is a separate Next.js app.

## How it works

1. A merchant signs up and sets its currency, VAT rate and invoice prefix.
2. It creates a **Product** ("Accounting Software") and a **Plan** for it ("Pro Monthly", 2,500 BDT per month, 14-day trial).
3. It adds a **Customer** and creates a **Subscription** to the plan.
4. When the trial ends, and every cycle after that, the billing job creates an **Invoice** with VAT and emails a pay link.
5. The customer pays through SSLCommerz, or the merchant records a **Payment** by hand.
6. A paid invoice keeps the subscription ACTIVE. An unpaid invoice becomes OVERDUE after its due date, and the subscription becomes PAST_DUE.
7. The dashboard shows MRR, renewals and overdue money.

```
Merchant
  Product -> Plan
  Customer -> Subscription (on a Plan) -> Invoice -> Payment
```

Example: a 2,500 BDT plan plus 15% VAT (375 BDT) gives an invoice total of 2,875 BDT.

A **User** works for a merchant (as OWNER or ADMIN) and logs in. A **Customer** is the merchant's own client: they never log in and pay through an emailed link.

## Tech stack

- Node.js, Express 5, TypeScript (built with tsup, run in development with tsx)
- PostgreSQL with Prisma 7 (`@prisma/adapter-pg`)
- Zod for request validation
- JWT access tokens and rotating refresh tokens (bcrypt for passwords)
- Nodemailer for email
- Vitest for tests
- Planned: pg-boss for background jobs, S3-compatible storage for invoice PDFs, SSLCommerz for payments

## Getting started

### Requirements

- Node.js 20 or later
- PostgreSQL
- npm

### Install

```bash
git clone <repository-url>
cd project-starter-kit-express
npm install
```

`npm install` also runs `prisma generate`, which writes the Prisma client to `src/generated/prisma`.

### Environment

```bash
cp .env.example .env
```

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | yes | PostgreSQL connection string |
| `JWT_ACCESS_SECRET` | yes | Secret for signing access tokens |
| `JWT_ACCESS_EXPIRES_IN` | no | Access token lifetime, default `15m` |
| `JWT_REFRESH_EXPIRES_IN` | no | Refresh token lifetime, default `7d` |
| `PORT` | no | API port, default `5000` |
| `NODE_ENV` | no | `development` shows error details and stack traces |
| `FRONTEND_URL` | no | Allowed CORS origin |
| `TEST_DATABASE_URL` | for integration tests | A separate database. Tests refuse to run without it |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | no | Email. With `SMTP_HOST` empty, emails are logged instead of sent |

Never commit `.env`.

### Database

Apply the existing migrations:

```bash
npm run db:deploy
```

### Run

```bash
npm run dev          # development, reloads on change
npm run build        # prisma generate + tsup into dist/
npm start            # run the build
```

The API listens on `http://localhost:5000`.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the API with tsx in watch mode |
| `npm run build` | Generate the Prisma client and bundle with tsup |
| `npm start` | Run `dist/server.js` |
| `npm run typecheck` | `tsc --noEmit` over `src` and `tests` |
| `npm test` | All tests |
| `npm run test:unit` | Unit tests, no database needed |
| `npm run test:integration` | Integration tests against `TEST_DATABASE_URL` |
| `npm run db:deploy` | Apply migrations (`prisma migrate deploy`) |
| `npx prisma validate` / `format` / `generate` | Check, format or regenerate from the schema |

## Tests

Unit tests live in `tests/unit` and need no database. Integration tests live in `tests/integration` and run against `TEST_DATABASE_URL`, which must point to a different database than `DATABASE_URL`. Prepare that database once:

```bash
DATABASE_URL=$TEST_DATABASE_URL npx prisma migrate deploy
npm run test:integration
```

## Project structure

```
prisma/
  schema/            one .prisma file per area, 18 models
  migrations/
src/
  app.ts             Express app; routes are registered here
  server.ts          starts the API
  generated/prisma/  generated Prisma client (not committed)
  app/
    config/          environment variables
    errors/          AppError
    lib/             prisma client, tenant-scoped client, mailer
    middleware/      auth, checkTenant, checkRole, validateRequest, error handler
    utils/           response, pagination, money, clock, activity log, JWT, cookies
    module/          one folder per feature
tests/
  unit/
  integration/
docs/                project description
api/index.js         Vercel entry
```

Every feature module has the same five files:

| File | Responsibility |
|---|---|
| `*.route.ts` | Paths and middleware order |
| `*.validation.ts` | Zod schemas for body, params and query |
| `*.controller.ts` | Reads the request, calls the service, sends the response |
| `*.service.ts` | Business rules, transactions and Prisma queries |
| `*.interface.ts` | Shared types |

`src/app/module/auth` is the reference module.

## API

Base path: `/api/v1`

### Auth (done)

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/v1/auth/register` | Create an account |
| POST | `/api/v1/auth/login` | Log in, returns tokens and sets cookies |
| GET | `/api/v1/auth/me` | Current user and their merchants |
| POST | `/api/v1/auth/refresh-token` | Rotate the refresh token |
| POST | `/api/v1/auth/logout` | Revoke the refresh token |

Send the access token as `Authorization: Bearer <token>` or the `accessToken` cookie.

### Merchant-scoped requests

Every merchant endpoint also needs the `X-Merchant-Id` header. The API checks that the logged-in user is a member of that merchant, and every query is limited to that merchant's data.

| Status | Meaning |
|---|---|
| 400 `MERCHANT_ID_REQUIRED` | Header missing |
| 403 `MERCHANT_ACCESS_DENIED` | Not a member, or the merchant is inactive |
| 403 `INSUFFICIENT_ROLE` | Role not allowed for this action |

### Responses

Success:

```json
{ "success": true, "statusCode": 200, "message": "...", "data": {}, "meta": { "page": 1, "limit": 20, "total": 41, "totalPages": 3 } }
```

`meta` appears on lists only. Money is returned as a string with two decimals, for example `"2875.00"`.

Error:

```json
{ "success": false, "statusCode": 422, "code": "PLAN_INACTIVE", "message": "..." }
```

## Roadmap

Auth and the shared helpers are done. The other modules have empty skeletons and are built in this order:

1. `merchant`, `member`: merchant settings, team invitations and roles
2. `product`, `plan`: catalog
3. `customer`
4. `invoice`: numbering, VAT and voiding
5. `subscription`: trial, cancel, pause, resume and plan change
6. `billing`: renewal and overdue jobs, the simulation clock and a separate worker process
7. `payment`: manual payments with idempotency
8. `gateway`, `pay`, `webhook`: SSLCommerz, the public pay page and payment callbacks
9. `notification`: email queue and invoice PDFs
10. `analytics`, `activity`: dashboard summary and audit log

Not in the MVP: payment reminders and dunning, refunds, credit notes, coupons, proration, detailed revenue analytics, a customer portal, a public API and Stripe.

The MVP is done when one merchant can create a plan, subscribe a customer, have the system invoice them on the renewal date, collect the payment and see it on the dashboard.

## Principles

- **Merchants never see each other's data.** Every tenant query filters by `merchantId`.
- **Money is always correct.** `Prisma.Decimal` for all arithmetic, no duplicate invoices, no lost payments.
- **Simple code.** Small modules that all look like `auth`.

## Deployment

The API can run on Vercel: `vercel.json` sends every request to `api/index.js`, which serves the built `dist/app.js`. The billing worker (planned) needs a normal long-running server, because Vercel functions do not run background jobs.

Before deploying, apply migrations with `npm run db:deploy`.

## Author

Mahib Alam Khan

## License

ISC
