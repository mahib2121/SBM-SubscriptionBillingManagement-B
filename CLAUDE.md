# Subscription Billing Platform: backend

Multi-tenant API that lets a business (merchant) define plans, subscribe its customers, invoice them every cycle, collect payment and see recurring revenue. First market: Bangladesh (BDT, Asia/Dhaka, SSLCommerz).

Module specs are in `docs/MODULES.md`. Before working on a module, read its section and the "Shared rules" section there.

## Stack

Express.js, TypeScript (built with tsup), Prisma (configured in `prisma.config.ts`), PostgreSQL, Zod, JWT auth, pg-boss (background jobs), Nodemailer (email), S3-compatible storage (invoice PDFs), SSLCommerz (payments).

## Commands

- Dev server: `npm run dev` (tsx watch on `src/server.ts`)
- Build / start: `npm run build` (prisma generate + tsup), then `npm start`
- Worker: added in Step 6
- Type-check: `npm run typecheck` (`tsc --noEmit`, covers `src` and `tests`)
- Lint: none configured yet
- Test: `npm test` (all), `npm run test:unit` (no database), `npm run test:integration` (needs `TEST_DATABASE_URL`; refuses to run without it or if it equals `DATABASE_URL`)
- Prepare the test database: `DATABASE_URL=$TEST_DATABASE_URL npx prisma migrate deploy`
- Prisma: `npx prisma format`, `npx prisma validate`, `npx prisma generate`. Apply migrations with `npm run db:deploy`

## Project structure

```
prisma/
  schema/                      one .prisma file per area (18 models, complete)
  migrations/                  init and billing_models already applied
src/
  app.ts                       Express app; routes are registered here
  server.ts                    starts the API
  worker.ts                    NEW in Step 6: starts the background jobs
  app/
    config/index.ts            all environment variables are read here
    errors/AppError.ts
    lib/prisma.ts              the only place a Prisma client is created
    middleware/                checkAuth, validateRequest, globalErrorHandler, notFound
    utils/                     catchAsync, sendResponse, jwt, cookie, duration
    module/
      auth/                    done, use as the reference
        auth.controller.ts
        auth.interface.ts
        auth.route.ts
        auth.service.ts
        auth.validation.ts
      product/                 every new module has the same five files
        product.controller.ts
        product.interface.ts
        product.route.ts
        product.service.ts
        product.validation.ts
tests/                         NEW in Step 0
docs/MODULES.md                module specs and build order
api/index.js, vercel.json      Vercel deployment entry; do not change unless I ask
```

Always reuse what exists: `AppError` for errors, `catchAsync` around controllers, `sendResponse` for responses, `validateRequest` for Zod, `checkAuth` for login, `config` for environment variables. Do not write a second version of any of them.

What each file does:

| File | Responsibility |
|---|---|
| `*.route.ts` | Paths and middleware order: auth, tenant, role, validation, controller |
| `*.validation.ts` | Zod schemas for body, params and query |
| `*.controller.ts` | Read the request, call the service, send the response. No business rules, no Prisma |
| `*.service.ts` | Business rules, transactions and Prisma queries |
| `*.interface.ts` | Types shared inside or outside the module |

- **Copy the auth module's style**: naming, exports, error class, response helper, async wrapper, imports. If this file and the auth code disagree on style, follow the auth code.
- Folder and file names are singular (`product`, `plan`, `invoice`). URLs are plural (`/products`).
- A module changes another module's data only through that module's service functions. Pass the transaction client (`tx`) when both must commit together.
- Add an extra file to a module only when `docs/MODULES.md` names it.

## Rules that must never break

**Tenancy**
- The merchant comes from the `X-Merchant-Id` header, checked against the user's Membership. Never read `merchantId` from the body, query or params.
- Every query on a tenant table filters by `merchantId`. Raw SQL must filter by hand.
- Before saving an id from the client (`planId`, `customerId`, `productId`), check that the record belongs to this merchant. If not, return 404.

**Money**
- Use `Prisma.Decimal` for all arithmetic. Never use JavaScript numbers for money.
- Return money as strings with two decimals (`"2500.00"`). `Decimal.toString()` gives `"2500"`, so format explicitly.
- An invoice's lines, amounts and customer details never change once it is OPEN.
- Payment amount and currency come from the stored invoice, never from the browser.

**Time**
- In billing code, never call `new Date()` for "now". Use the clock helper, so the simulation works.
- Store UTC. Calculate periods and calendar months in the merchant's timezone.

**Consistency**
- Changes to an invoice, payment and subscription that belong together run in one transaction.
- Job logic lives in plain functions in the module. `worker.ts` only schedules them, so a job can also be started another way.
- Never call a gateway, SMTP or storage inside a database transaction.
- Every create, update, cancel, void and manual payment writes an ActivityLog row in the same transaction. Never log secrets, tokens or password hashes.

## API conventions

- Base path: `/api/v1`
- Success: `{ "success": true, "data": ... }`; lists add `meta: { page, limit, total }`
- Error: `{ "success": false, "error": { "code": "PLAN_INACTIVE", "message": "..." } }`
- Status codes: 400 bad input, 401 not logged in, 403 not allowed, 404 not found or not yours, 409 conflict, 422 business rule broken
- Lists accept `page` (default 1), `limit` (default 20, max 100), and `search`, `status`, `from`, `to` where they make sense

## Roles

- `OWNER`: everything, including merchant settings, team and gateways
- `ADMIN`: products, plans, customers, subscriptions, invoices, payments, analytics
- `PLATFORM_ADMIN` is stored on User. No endpoints for it yet

## Do not

- Do not change the auth module, `prisma/schema/` or anything in `prisma/migrations/` unless I ask. If the schema is missing something, stop and tell me.
- Do not run `prisma migrate reset`, `prisma db push` or any command that drops data.
- Do not install or upgrade Prisma. `prisma@latest` is a different major version.
- Do not build Phase 2 features (listed in `docs/MODULES.md`).
- Do not commit `.env` or print secrets. Add new variables to `.env.example`.
- Do not add a library when the project already has one for the job.

## Finishing a task

1. Type-check, lint and tests pass.
2. The new routes are registered in the same place as the auth routes.
3. Report: files created, endpoints added, test results, and anything in the spec you could not follow.

Work on one module at a time and stop when it is done.
