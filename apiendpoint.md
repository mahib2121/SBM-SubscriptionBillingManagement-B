# API endpoints

Every endpoint the API serves today, with what it takes and what it returns.
Only routes registered in `src/app.ts` are documented in full: **auth**, **merchant**, **members**, **products**, **plans**, **customers**, **subscriptions**, **invoices**, **payments**, **webhooks** and **analytics**.
[Not reachable yet](#not-reachable-yet) lists the ones the design document asks for that are not built.

Last checked against the code: 2026-12-25.

- Base URL: `http://localhost:<PORT>/api/v1`
- Body format: JSON (`Content-Type: application/json`)
- Dates: ISO 8601 strings in UTC, e.g. `"2026-12-20T00:00:00.000Z"`
- Money: strings with two decimals, e.g. `"2500.00"`

---

## Contents

- [Common rules](#common-rules)
- [Auth](#auth)
  - [POST /auth/register](#post-authregister)
  - [POST /auth/login](#post-authlogin)
  - [GET /auth/me](#get-authme)
  - [POST /auth/refresh-token](#post-authrefresh-token)
  - [POST /auth/logout](#post-authlogout)
- [Merchant](#merchant)
  - [GET /merchant](#get-merchant)
  - [PATCH /merchant](#patch-merchant)
- [Team members](#team-members)
  - [GET /members](#get-members)
  - [POST /members](#post-members)
  - [PATCH /members/:id](#patch-membersid)
  - [DELETE /members/:id](#delete-membersid)
- [Products](#products)
  - [GET /products](#get-products)
  - [POST /products](#post-products)
  - [GET /products/:id](#get-productsid)
  - [PATCH /products/:id](#patch-productsid)
  - [DELETE /products/:id](#delete-productsid)
- [Plans](#plans)
  - [GET /plans](#get-plans)
  - [POST /plans](#post-plans)
  - [GET /plans/:id](#get-plansid)
  - [PATCH /plans/:id](#patch-plansid)
  - [POST /plans/:id/archive](#post-plansidarchive)
- [Customers](#customers)
  - [GET /customers](#get-customers)
  - [POST /customers](#post-customers)
  - [GET /customers/:id](#get-customersid)
  - [PATCH /customers/:id](#patch-customersid)
  - [GET /customers/:id/subscriptions](#get-customersidsubscriptions)
- [Subscriptions](#subscriptions)
  - [GET /subscriptions](#get-subscriptions)
  - [POST /subscriptions](#post-subscriptions)
  - [GET /subscriptions/:id](#get-subscriptionsid)
  - [POST /subscriptions/:id/cancel](#post-subscriptionsidcancel)
  - [POST /subscriptions/:id/pause](#post-subscriptionsidpause)
  - [POST /subscriptions/:id/resume](#post-subscriptionsidresume)
- [Invoices](#invoices)
  - [GET /invoices](#get-invoices)
  - [GET /invoices/:id](#get-invoicesid)
  - [GET /invoices/:id/pdf](#get-invoicesidpdf)
  - [POST /invoices/:id/send](#post-invoicesidsend)
  - [POST /invoices/:id/void](#post-invoicesidvoid)
- [Payments](#payments)
  - [GET /payments](#get-payments)
  - [POST /invoices/:id/pay-link](#post-invoicesidpay-link)
- [Webhooks](#webhooks)
  - [POST /webhooks/stripe](#post-webhooksstripe)
- [Analytics](#analytics)
  - [GET /analytics/summary](#get-analyticssummary)
  - [GET /analytics/mrr](#get-analyticsmrr)
  - [GET /analytics/churn](#get-analyticschurn)
  - [GET /analytics/renewals](#get-analyticsrenewals)
- [Not reachable yet](#not-reachable-yet)
- [API reference pages](#api-reference-pages)
- [Enums](#enums)

---

## Common rules

### Headers

| Header | When | Value |
|---|---|---|
| `Authorization` | Every endpoint marked **Login** | `Bearer <accessToken>`. Browsers can use the `accessToken` cookie instead |
| `X-Merchant-Id` | Every endpoint marked **Merchant** | The id of the merchant to act on. The user must have a Membership in it |

### Roles

| Role | Can do |
|---|---|
| `OWNER` | Everything |
| `ADMIN` | Products, plans, customers, subscriptions, invoices, payments, analytics |

An endpoint marked **Any member** accepts both roles. One marked **OWNER, ADMIN** also accepts both, but the check is explicit so it can be tightened later.

### Success response

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Customer retrieved successfully",
  "data": { }
}
```

List endpoints also return `meta`:

```json
"meta": { "page": 1, "limit": 20, "total": 42, "totalPages": 3 }
```

### Error response

```json
{
  "success": false,
  "statusCode": 404,
  "code": "CUSTOMER_NOT_FOUND",
  "message": "Customer not found"
}
```

A validation error (400) adds `errors`:

```json
{
  "success": false,
  "statusCode": 400,
  "message": "Validation failed",
  "errors": [
    { "path": "email", "message": "Invalid email address" }
  ]
}
```

`code` is missing on some errors (for example most auth errors). In development, `stack` is added too.

### Errors every protected endpoint can return

| Status | Code | When |
|---|---|---|
| 401 | – | No access token, or it is invalid or expired |
| 403 | – | The user account is deactivated |
| 400 | `MERCHANT_ID_REQUIRED` | `X-Merchant-Id` header is missing (Merchant endpoints) |
| 403 | `MERCHANT_ACCESS_DENIED` | No membership in that merchant, or the merchant is inactive or deleted |
| 403 | `INSUFFICIENT_ROLE` | The user's role is not allowed (OWNER, ADMIN endpoints) |
| 400 | – | `Validation failed` (bad body, params or query) |

### Paging

List endpoints take `page` (default 1) and `limit` (default 20, max 100) in the query string.

---

## Auth

Login and register set two httpOnly cookies, `accessToken` and `refreshToken`, and return the same tokens in the body.

### POST /auth/register

Creates a user account and logs it in.

**Access:** Public

**Body**

| Field | Type | Required | Rules |
|---|---|---|---|
| `name` | string | yes | 1–100 characters |
| `email` | string | yes | Valid email; stored lowercase |
| `password` | string | yes | 8–72 characters |
| `phone` | string | no | 5–20 characters |

```json
{
  "name": "Rahim Uddin",
  "email": "rahim@acme.com.bd",
  "password": "secret1234",
  "phone": "01711000000"
}
```

**Response `201 Created`**

```json
{
  "success": true,
  "statusCode": 201,
  "message": "User registered successfully",
  "data": {
    "user": {
      "id": "cm5user0001",
      "email": "rahim@acme.com.bd",
      "name": "Rahim Uddin",
      "phone": "01711000000",
      "platformRole": "USER",
      "emailVerified": null,
      "lastLoginAt": "2026-12-23T10:00:00.000Z",
      "isActive": true,
      "createdAt": "2026-12-23T10:00:00.000Z",
      "updatedAt": "2026-12-23T10:00:00.000Z",
      "deletedAt": null
    },
    "accessToken": "eyJhbGciOi...",
    "refreshToken": "q8V3x..."
  }
}
```

**Errors:** `409` a user with this email already exists.

---

### POST /auth/login

**Access:** Public

**Body**

| Field | Type | Required | Rules |
|---|---|---|---|
| `email` | string | yes | Valid email |
| `password` | string | yes | Not empty |

```json
{ "email": "rahim@acme.com.bd", "password": "secret1234" }
```

**Response `200 OK`**: same shape as register (`user`, `accessToken`, `refreshToken`), message `User logged in successfully`.

**Errors:** `401` invalid email or password · `403` account deleted or deactivated.

---

### GET /auth/me

Returns the logged-in user and the merchants they belong to. Use this to pick the `X-Merchant-Id` value.

**Access:** Login

**Input:** none

**Response `200 OK`**

```json
{
  "success": true,
  "statusCode": 200,
  "message": "User profile fetched successfully",
  "data": {
    "id": "cm5user0001",
    "email": "rahim@acme.com.bd",
    "name": "Rahim Uddin",
    "phone": "01711000000",
    "platformRole": "USER",
    "emailVerified": null,
    "lastLoginAt": "2026-12-23T10:00:00.000Z",
    "isActive": true,
    "createdAt": "2026-12-23T10:00:00.000Z",
    "updatedAt": "2026-12-23T10:00:00.000Z",
    "deletedAt": null,
    "memberships": [
      {
        "id": "cm5mem0001",
        "role": "OWNER",
        "merchant": { "id": "cm5mer0001", "name": "Acme Ltd", "slug": "acme", "isActive": true }
      }
    ]
  }
}
```

**Errors:** `404` user not found.

---

### POST /auth/refresh-token

Swaps a refresh token for a new access token and a new refresh token. The old refresh token stops working. Using an old token again logs the user out everywhere.

**Access:** Public (needs a refresh token)

**Body** (optional if the `refreshToken` cookie is sent)

| Field | Type | Required |
|---|---|---|
| `refreshToken` | string | no, if the cookie is present |

**Response `200 OK`**

```json
{
  "success": true,
  "statusCode": 200,
  "message": "New tokens generated successfully",
  "data": { "accessToken": "eyJhbGciOi...", "refreshToken": "Zt7p..." }
}
```

**Errors:** `401` token missing, invalid, already used or expired · `403` account deleted or deactivated.

---

### POST /auth/logout

Revokes the refresh token and clears both cookies.

**Access:** Public

**Body:** optional `{ "refreshToken": "..." }`; the cookie is used if present.

**Response `200 OK`**

```json
{ "success": true, "statusCode": 200, "message": "User logged out successfully", "data": null }
```

---

## Merchant

The merchant's profile and billing settings. The merchant is always the one in `X-Merchant-Id`.

Both endpoints need **Login** and **Merchant** (`Authorization` and `X-Merchant-Id`).

### Merchant object

| Field | Type | Notes |
|---|---|---|
| `id`, `name`, `slug` | string | |
| `email`, `phone`, `address`, `logoUrl`, `vatNumber` | string or null | |
| `defaultCurrency` | string | 3 letters, e.g. `"BDT"` |
| `timezone` | string | IANA name. Default `"Asia/Dhaka"` |
| `vatRate` | string | Percentage with two decimals, e.g. `"15.00"` |
| `invoicePrefix` | string | Start of every invoice number, e.g. `"ACME"` |
| `nextInvoiceSeq` | number | The next invoice's sequence number. Read-only |
| `invoiceDueDays` | number | Days from issue to due date. Default 7 |
| `isSandbox` | boolean | `true` turns on the simulation clock. Read-only |
| `isActive` | boolean | Read-only |
| `createdAt`, `updatedAt` | string | |

---

### GET /merchant

**Access:** Any member

**Response `200 OK`**

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Merchant retrieved successfully",
  "data": {
    "id": "cm5mer0001",
    "name": "Acme Software Ltd",
    "slug": "acme-software",
    "email": "billing@acme.com.bd",
    "phone": "01711000000",
    "address": "House 12, Road 5, Dhanmondi, Dhaka",
    "logoUrl": null,
    "vatNumber": "BIN-000123456",
    "defaultCurrency": "BDT",
    "timezone": "Asia/Dhaka",
    "vatRate": "15.00",
    "invoicePrefix": "ACME",
    "nextInvoiceSeq": 1,
    "invoiceDueDays": 7,
    "isSandbox": true,
    "isActive": true,
    "createdAt": "2026-12-20T04:00:00.000Z",
    "updatedAt": "2026-12-23T10:00:00.000Z"
  }
}
```

**Errors:** `404 MERCHANT_NOT_FOUND`.

---

### PATCH /merchant

Updates the merchant's settings. Send only the fields to change. Writes an ActivityLog entry (`merchant.update`).

**Access:** OWNER

**Body** (at least one field; unknown fields are rejected)

| Field | Type | Rules |
|---|---|---|
| `name` | string | 1–200 characters |
| `email` | string or null | Valid email, max 254; stored lowercase |
| `phone` | string or null | Max 30 characters |
| `address` | string or null | Max 500 characters |
| `logoUrl` | string or null | Valid URL, max 500 |
| `vatNumber` | string or null | Max 80 characters |
| `defaultCurrency` | string | 3 letters; stored uppercase |
| `timezone` | string | 1–100 characters |
| `vatRate` | number or string | 0–100, at most 2 decimals |
| `invoicePrefix` | string | 1–20 characters; stored uppercase |
| `invoiceDueDays` | number | Whole number, 0–365 |

```json
{ "vatRate": 15, "invoicePrefix": "acme", "invoiceDueDays": 10 }
```

**Response `200 OK`**: the updated [merchant object](#merchant-object), with message `"Merchant updated successfully"`.

**Errors:** `400` validation (including an empty body or an unknown field) · `403 INSUFFICIENT_ROLE` · `404 MERCHANT_NOT_FOUND`.

---

## Team members

The users who can log in to this merchant, and invitations for new ones.

All member endpoints need **Login** and **Merchant** (`Authorization` and `X-Merchant-Id`).

### Member object

```json
{
  "id": "cm5mem0001",
  "userId": "cm5user0001",
  "role": "OWNER",
  "createdAt": "2026-12-20T04:00:00.000Z",
  "updatedAt": "2026-12-20T04:00:00.000Z",
  "user": {
    "id": "cm5user0001",
    "name": "Rahim Uddin",
    "email": "rahim@acme.com.bd",
    "phone": "01711000000",
    "isActive": true,
    "lastLoginAt": "2026-12-23T10:00:00.000Z"
  }
}
```

`id` is the membership id. Use it in `/members/:id`, not the user id.

---

### GET /members

**Access:** OWNER, ADMIN

**Query**

| Field | Type | Notes |
|---|---|---|
| `page`, `limit` | number | See [Paging](#paging) |
| `search` | string | Matches the user's name or email. Max 100 characters |
| `role` | string | `OWNER` or `ADMIN` |

Newest first.

**Response `200 OK`**: a list of [member objects](#member-object) with `meta`. Message `"Members retrieved successfully"`.

---

### POST /members

Invites someone by email. Creates a `PENDING` invitation that expires after 7 days and emails a link to `<FRONTEND_URL>/invitations/accept?token=...`. If `FRONTEND_URL` is not set, the email contains the raw token instead. A failed email does not fail the request. Writes an ActivityLog entry (`member.invite`).

**Access:** OWNER

**Body**

| Field | Type | Required | Rules |
|---|---|---|---|
| `email` | string | yes | Valid email, max 254; stored lowercase |
| `role` | string | no | `OWNER` or `ADMIN`. Default `ADMIN` |

```json
{ "email": "karim@acme.com.bd", "role": "ADMIN" }
```

**Response `201 Created`**

```json
{
  "success": true,
  "statusCode": 201,
  "message": "Invitation sent successfully",
  "data": {
    "id": "cm5inv0001",
    "merchantId": "cm5mer0001",
    "email": "karim@acme.com.bd",
    "role": "ADMIN",
    "status": "PENDING",
    "invitedById": "cm5user0001",
    "expiresAt": "2027-01-01T10:00:00.000Z",
    "createdAt": "2026-12-25T10:00:00.000Z"
  }
}
```

The token itself is never returned.

**Errors:** `403 INSUFFICIENT_ROLE` · `409 MEMBER_ALREADY_EXISTS` · `409 INVITATION_ALREADY_EXISTS` (a pending, unexpired invitation for this email).

> There is no endpoint to accept an invitation yet. See [Not reachable yet](#not-reachable-yet).

---

### PATCH /members/:id

Changes a member's role. Writes an ActivityLog entry (`member.updateRole`). Sending the role the member already has changes nothing and returns the member.

**Access:** OWNER

**Body** (unknown fields are rejected)

```json
{ "role": "OWNER" }
```

**Response `200 OK`**: the updated [member object](#member-object). Message `"Member role updated successfully"`.

**Errors:** `403 INSUFFICIENT_ROLE` · `404 MEMBER_NOT_FOUND` · `422 LAST_OWNER_REQUIRED` (demoting the only owner).

---

### DELETE /members/:id

Removes a member from this merchant. The user account stays. Writes an ActivityLog entry (`member.remove`).

**Access:** OWNER

**Response `200 OK`**: the removed [member object](#member-object). Message `"Member removed successfully"`.

**Errors:** `403 INSUFFICIENT_ROLE` · `404 MEMBER_NOT_FOUND` · `422 LAST_OWNER_REQUIRED` (removing the only owner).

---

## Products

A product is what the merchant sells ("Accounting Software"). Prices live on its [plans](#plans).

All product endpoints need **Login** and **Merchant** (`Authorization` and `X-Merchant-Id`).

### Product object

| Field | Type | Notes |
|---|---|---|
| `id` | string | |
| `merchantId` | string | |
| `name` | string | |
| `description` | string \| null | |
| `isActive` | boolean | `false` once archived |
| `createdAt`, `updatedAt` | date | |
| `deletedAt` | date \| null | Deleted products are never returned |

---

### GET /products

**Access:** Any member

**Query**

| Field | Type | Notes |
|---|---|---|
| `page`, `limit` | number | See [Paging](#paging) |
| `search` | string | Matches the name, case-insensitive; ≤ 100 |
| `status` | `active` \| `archived` | Leave out for both |

**Response `200 OK`**: a list of [product objects](#product-object), newest first, each with `_count: { plans }`, plus `meta`.

---

### POST /products

**Access:** OWNER, ADMIN

**Body**

| Field | Type | Required | Rules |
|---|---|---|---|
| `name` | string | yes | 1–200 characters |
| `description` | string \| null | no | ≤ 2000 |

```json
{ "name": "Accounting Software", "description": "Cloud bookkeeping for small shops" }
```

**Response `201 Created`**: the [product object](#product-object).

Writes an ActivityLog row `product.create`.

---

### GET /products/:id

**Access:** Any member

**Response `200 OK`**: the [product object](#product-object) with `plans`, an array of [plan objects](#plan-object) (archived ones included), newest first.

**Errors:** `404 PRODUCT_NOT_FOUND`.

---

### PATCH /products/:id

**Access:** OWNER, ADMIN

**Body**: `name` and/or `description`, same rules as create. At least one is required; any other field is a `400`.

**Response `200 OK`**: the updated [product object](#product-object).

**Errors:** `404 PRODUCT_NOT_FOUND`.

Writes an ActivityLog row `product.update` with before and after.

---

### DELETE /products/:id

Archives the product: sets `isActive` to `false` and archives all its active plans in the same transaction. Nothing is deleted, and existing subscriptions keep renewing.

**Access:** OWNER, ADMIN

**Response `200 OK`**: the [product object](#product-object) plus `archivedPlanIds`, the plans this call archived.

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Product archived successfully",
  "data": { "id": "cm5prd0001", "name": "Accounting Software", "isActive": false, "archivedPlanIds": ["cm5pln0001"] }
}
```

**Errors:** `404 PRODUCT_NOT_FOUND` · `409 PRODUCT_ALREADY_ARCHIVED`.

Writes an ActivityLog row `product.archive`.

---

## Plans

A plan is a price for a product: amount, currency and billing interval. Each subscription copies the plan's price when it is created, so changing or archiving a plan never changes existing subscriptions.

All plan endpoints need **Login** and **Merchant** (`Authorization` and `X-Merchant-Id`).

### Plan object

| Field | Type | Notes |
|---|---|---|
| `id` | string | |
| `merchantId` | string | |
| `productId` | string | |
| `product` | object | `{ id, name, isActive }` |
| `name` | string | |
| `amount` | string | Money, e.g. `"2500.00"` |
| `currency` | string | ISO 4217, e.g. `"BDT"` |
| `interval` | `DAY` \| `WEEK` \| `MONTH` \| `YEAR` | |
| `intervalCount` | number | `MONTH` × 3 = quarterly |
| `trialDays` | number | |
| `setupFee` | string | Money; charged once, on the first invoice |
| `isActive` | boolean | `false` once archived; archived plans cannot get new subscriptions |
| `createdAt`, `updatedAt` | date | |

---

### GET /plans

**Access:** Any member

**Query**

| Field | Type | Notes |
|---|---|---|
| `page`, `limit` | number | See [Paging](#paging) |
| `search` | string | Matches the name, case-insensitive; ≤ 100 |
| `status` | `active` \| `archived` | Leave out for both |
| `productId` | string | Only this product's plans |
| `interval` | `DAY` \| `WEEK` \| `MONTH` \| `YEAR` | |

**Response `200 OK`**: a list of [plan objects](#plan-object), newest first, plus `meta`.

---

### POST /plans

**Access:** OWNER, ADMIN

**Body**

| Field | Type | Required | Rules |
|---|---|---|---|
| `productId` | string | yes | An active product of this merchant |
| `name` | string | yes | 1–200 characters |
| `amount` | number \| string | yes | > 0, at most 2 decimals, e.g. `2500` or `"2500.00"` |
| `currency` | string | no | 3 letters; stored uppercase. Default: the merchant's `defaultCurrency` |
| `interval` | enum | no | `DAY`, `WEEK`, `MONTH`, `YEAR`. Default `MONTH` |
| `intervalCount` | number | no | 1–12. Default 1 |
| `trialDays` | number | no | 0–365. Default 0 |
| `setupFee` | number \| string | no | ≥ 0, at most 2 decimals. Default 0 |

```json
{
  "productId": "cm5prd0001",
  "name": "Pro Monthly",
  "amount": 2500,
  "currency": "BDT",
  "interval": "MONTH",
  "intervalCount": 1,
  "trialDays": 14,
  "setupFee": 0
}
```

**Response `201 Created`**

```json
{
  "success": true,
  "statusCode": 201,
  "message": "Plan created successfully",
  "data": {
    "id": "cm5pln0001",
    "merchantId": "cm5mer0001",
    "productId": "cm5prd0001",
    "name": "Pro Monthly",
    "amount": "2500.00",
    "currency": "BDT",
    "interval": "MONTH",
    "intervalCount": 1,
    "trialDays": 14,
    "setupFee": "0.00",
    "isActive": true,
    "product": { "id": "cm5prd0001", "name": "Accounting Software", "isActive": true },
    "createdAt": "2026-12-23T10:00:00.000Z",
    "updatedAt": "2026-12-23T10:00:00.000Z"
  }
}
```

**Errors:** `404 PRODUCT_NOT_FOUND` the product does not exist or belongs to another merchant · `422 PRODUCT_INACTIVE` the product is archived.

Writes an ActivityLog row `plan.create`.

---

### GET /plans/:id

**Access:** Any member

**Response `200 OK`**: the [plan object](#plan-object) plus `activeSubscriptions`, the number of its subscriptions that are `TRIALING`, `ACTIVE`, `PAST_DUE` or `PAUSED`.

**Errors:** `404 PLAN_NOT_FOUND`.

---

### PATCH /plans/:id

Changes apply to new subscriptions only.

**Access:** OWNER, ADMIN

**Body**: any of `name`, `amount`, `trialDays`, `setupFee`, same rules as create. At least one is required. `productId`, `currency`, `interval` and `intervalCount` cannot change: sending them is a `400`. To change those, create a new plan and archive the old one.

**Response `200 OK`**: the updated [plan object](#plan-object).

**Errors:** `404 PLAN_NOT_FOUND`.

Writes an ActivityLog row `plan.update` with before and after.

---

### POST /plans/:id/archive

Stops selling the plan. Existing subscriptions on it keep renewing.

**Access:** OWNER, ADMIN

**Input:** none

**Response `200 OK`**: the [plan object](#plan-object) with `isActive: false`.

**Errors:** `404 PLAN_NOT_FOUND` · `409 PLAN_ALREADY_ARCHIVED`.

Writes an ActivityLog row `plan.archive`.

---

## Customers

A customer is the merchant's own client who receives invoices. Customers do not log in.

All customer endpoints need **Login** and **Merchant** (`Authorization` and `X-Merchant-Id`).

### Customer object

| Field | Type | Notes |
|---|---|---|
| `id` | string | |
| `merchantId` | string | |
| `name` | string | |
| `email` | string | Lowercase |
| `phone` | string \| null | |
| `company` | string \| null | |
| `billingAddress` | string \| null | |
| `vatNumber` | string \| null | BIN / VAT registration number |
| `createdAt`, `updatedAt` | date | |
| `deletedAt` | date \| null | Deleted customers are never returned |

---

### GET /customers

Lists the merchant's customers, newest first.

**Access:** Any member

**Query**

| Param | Type | Required | Rules |
|---|---|---|---|
| `page` | number | no | ≥ 1, default 1 |
| `limit` | number | no | 1–100, default 20 |
| `search` | string | no | ≤ 100 chars; matches name, email or company (case-insensitive) |

Example: `GET /customers?page=1&limit=20&search=acme`

**Response `200 OK`**

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Customers retrieved successfully",
  "data": [
    {
      "id": "cm5cus0001",
      "merchantId": "cm5mer0001",
      "name": "Karim Traders",
      "email": "billing@karim.com.bd",
      "phone": "01811000000",
      "company": "Karim Traders Ltd",
      "billingAddress": "House 12, Road 5, Dhanmondi, Dhaka",
      "vatNumber": "000123456-0101",
      "createdAt": "2026-12-23T10:05:00.000Z",
      "updatedAt": "2026-12-23T10:05:00.000Z",
      "deletedAt": null,
      "_count": { "subscriptions": 1 }
    }
  ],
  "meta": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
}
```

---

### POST /customers

**Access:** OWNER, ADMIN

**Body**

| Field | Type | Required | Rules |
|---|---|---|---|
| `name` | string | yes | 1–160 characters |
| `email` | string | yes | Valid email, ≤ 254; stored lowercase; unique per merchant |
| `phone` | string \| null | no | ≤ 30 |
| `company` | string \| null | no | ≤ 160 |
| `billingAddress` | string \| null | no | ≤ 500 |
| `vatNumber` | string \| null | no | ≤ 80 |

```json
{
  "name": "Karim Traders",
  "email": "Billing@Karim.com.bd",
  "phone": "01811000000",
  "company": "Karim Traders Ltd",
  "billingAddress": "House 12, Road 5, Dhanmondi, Dhaka",
  "vatNumber": "000123456-0101"
}
```

**Response `201 Created`**: the [customer object](#customer-object).

**Errors:** `409 CUSTOMER_EMAIL_EXISTS` another customer of this merchant has this email.

Writes an ActivityLog row `customer.create`.

---

### GET /customers/:id

**Access:** Any member

**Params:** `id`: customer id

**Response `200 OK`**: the [customer object](#customer-object) plus counts:

```json
"_count": { "subscriptions": 1, "invoices": 0 }
```

**Errors:** `404 CUSTOMER_NOT_FOUND` (also returned when the customer belongs to another merchant).

---

### PATCH /customers/:id

Updates only the fields sent.

**Access:** OWNER, ADMIN

**Params:** `id`: customer id

**Body:** any of the fields from [POST /customers](#post-customers), all optional, with the same rules. At least one field is required. Send `null` to clear an optional field.

```json
{ "phone": "01911000000", "company": null }
```

**Response `200 OK`**: the updated [customer object](#customer-object).

**Errors:** `400` empty body · `404 CUSTOMER_NOT_FOUND` · `409 CUSTOMER_EMAIL_EXISTS`.

Writes an ActivityLog row `customer.update` with before and after.

---

### GET /customers/:id/subscriptions

Every subscription of one customer, newest first. Not paginated.

**Access:** Any member

**Params:** `id`: customer id

**Response `200 OK`**

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Customer subscriptions retrieved successfully",
  "data": [
    {
      "id": "cm5sub0001",
      "status": "TRIALING",
      "amount": "2500.00",
      "currency": "BDT",
      "...": "all other subscription fields",
      "plan": {
        "id": "cm5pln0001",
        "name": "Pro Monthly",
        "amount": "2500.00",
        "currency": "BDT",
        "interval": "MONTH",
        "intervalCount": 1
      }
    }
  ]
}
```

**Errors:** `404 CUSTOMER_NOT_FOUND`.

---

## Subscriptions

A subscription puts one customer on one plan. Price terms (`amount`, `currency`, `interval`, `intervalCount`, `setupFee`) are copied from the plan when it is created, so later plan edits don't change it.

All subscription endpoints need **Login** and **Merchant**.

Dates are calculated in the merchant's timezone (default `Asia/Dhaka`) and stored in UTC. In sandbox merchants "now" is the simulation clock.

### Subscription object

| Field | Type | Notes |
|---|---|---|
| `id` | string | |
| `merchantId`, `customerId`, `planId` | string | |
| `status` | [SubscriptionStatus](#enums) | |
| `amount` | money string | Price per period, e.g. `"2500.00"` |
| `currency` | string | ISO code, e.g. `"BDT"` |
| `interval` | [BillingInterval](#enums) | |
| `intervalCount` | number | `MONTH` × 3 = quarterly |
| `setupFee` | money string | Charged once, on the first invoice |
| `startDate` | date | When the subscription began. Never changes |
| `trialEnd` | date \| null | |
| `currentPeriodStart` | date | |
| `currentPeriodEnd` | date | |
| `billingAnchorDay` | number | 1–31, day of month in the merchant's timezone |
| `nextBillingAt` | date \| null | `null` when paused or canceled |
| `pendingPlanId` | string \| null | |
| `cancelAtPeriodEnd` | boolean | `true` after a scheduled cancel |
| `cancelReason` | string \| null | |
| `canceledAt` | date \| null | |
| `pausedAt` | date \| null | |
| `createdAt`, `updatedAt` | date | |

---

### GET /subscriptions

Lists the merchant's subscriptions, newest first.

**Access:** Any member

**Query**

| Param | Type | Required | Rules |
|---|---|---|---|
| `page` | number | no | ≥ 1, default 1 |
| `limit` | number | no | 1–100, default 20 |
| `status` | [SubscriptionStatus](#enums) | no | Filter by status |
| `customerId` | string | no | Filter by customer |

Example: `GET /subscriptions?status=ACTIVE&page=1`

**Response `200 OK`**

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Subscriptions retrieved successfully",
  "data": [
    {
      "id": "cm5sub0001",
      "status": "ACTIVE",
      "amount": "2500.00",
      "setupFee": "0.00",
      "...": "all other subscription fields",
      "customer": { "id": "cm5cus0001", "name": "Karim Traders", "email": "billing@karim.com.bd" },
      "plan": {
        "id": "cm5pln0001",
        "name": "Pro Monthly",
        "amount": "2500.00",
        "currency": "BDT",
        "interval": "MONTH",
        "intervalCount": 1
      }
    }
  ],
  "meta": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
}
```

---

### POST /subscriptions

Subscribes a customer to a plan.

**Access:** OWNER, ADMIN

**Body**

| Field | Type | Required | Rules |
|---|---|---|---|
| `customerId` | string | yes | Must belong to this merchant and not be deleted |
| `planId` | string | yes | Must belong to this merchant; the plan and its product must be active |
| `startDate` | date string | no | Default: now |
| `skipTrial` | boolean | no | Default `false`. `true` ignores the plan's trial |

```json
{
  "customerId": "cm5cus0001",
  "planId": "cm5pln0001",
  "startDate": "2026-12-19T18:00:00.000Z",
  "skipTrial": false
}
```

**What happens**

- **Plan has a trial** (and `skipTrial` is false): `status` is `TRIALING`. `trialEnd`, `currentPeriodEnd` and `nextBillingAt` are set to the start plus the trial days. Example: a start on 20 Dec (Dhaka) with a 14-day trial ends on 3 Jan.
- **No trial:** `status` is `ACTIVE`. `currentPeriodEnd` and `nextBillingAt` are set to the start plus one interval.
- `billingAnchorDay` is the start day in the merchant's timezone. A subscription anchored on the 31st bills on the last day of shorter months.
- Writes subscription events (`CREATED`, then `TRIAL_STARTED` or `ACTIVATED`) and an ActivityLog row `subscription.create`.

**Response `201 Created`**: the [subscription object](#subscription-object) with the full `customer` and `plan`:

```json
{
  "success": true,
  "statusCode": 201,
  "message": "Subscription created successfully",
  "data": {
    "id": "cm5sub0001",
    "merchantId": "cm5mer0001",
    "customerId": "cm5cus0001",
    "planId": "cm5pln0001",
    "status": "TRIALING",
    "amount": "2500.00",
    "currency": "BDT",
    "interval": "MONTH",
    "intervalCount": 1,
    "setupFee": "0.00",
    "startDate": "2026-12-19T18:00:00.000Z",
    "trialEnd": "2027-01-02T18:00:00.000Z",
    "currentPeriodStart": "2026-12-19T18:00:00.000Z",
    "currentPeriodEnd": "2027-01-02T18:00:00.000Z",
    "billingAnchorDay": 20,
    "nextBillingAt": "2027-01-02T18:00:00.000Z",
    "pendingPlanId": null,
    "cancelAtPeriodEnd": false,
    "cancelReason": null,
    "canceledAt": null,
    "pausedAt": null,
    "createdAt": "2026-12-23T10:10:00.000Z",
    "updatedAt": "2026-12-23T10:10:00.000Z",
    "customer": { "...": "customer object" },
    "plan": {
      "id": "cm5pln0001",
      "productId": "cm5prd0001",
      "name": "Pro Monthly",
      "amount": "2500.00",
      "currency": "BDT",
      "interval": "MONTH",
      "intervalCount": 1,
      "trialDays": 14,
      "setupFee": "0.00",
      "isActive": true,
      "...": "other plan fields"
    }
  }
}
```

**Errors:** `404 CUSTOMER_NOT_FOUND` · `404 PLAN_NOT_FOUND` (missing, inactive, inactive product or another merchant's plan).

---

### GET /subscriptions/:id

One subscription with its customer, plan, event history and invoices.

**Access:** Any member

**Params:** `id`: subscription id

**Response `200 OK`**: the [subscription object](#subscription-object) plus:

```json
"customer": { "...": "customer object" },
"plan": { "...": "plan object" },
"events": [
  {
    "id": "cm5evt0002",
    "type": "TRIAL_STARTED",
    "fromStatus": null,
    "toStatus": "TRIALING",
    "meta": { "trialEnd": "2027-01-02T18:00:00.000Z" },
    "occurredAt": "2026-12-23T10:10:00.000Z",
    "createdAt": "2026-12-23T10:10:00.000Z"
  }
],
"invoices": [
  {
    "id": "cm5inv0001",
    "number": "ACME-2027-0001",
    "status": "OPEN",
    "currency": "BDT",
    "subtotal": "2500.00",
    "vatRate": "15.00",
    "vatAmount": "375.00",
    "total": "2875.00",
    "amountPaid": "0.00",
    "dueDate": "2027-01-10T18:00:00.000Z",
    "...": "other invoice fields"
  }
]
```

`events` and `invoices` are newest first.

**Errors:** `404 SUBSCRIPTION_NOT_FOUND`.

---

### POST /subscriptions/:id/cancel

Cancels now, or at the end of the current period.

**Access:** OWNER, ADMIN

**Params:** `id`: subscription id

**Body**

| Field | Type | Required | Rules |
|---|---|---|---|
| `immediately` | boolean | no | Default `false` |
| `reason` | string | no | ≤ 500 characters |

```json
{ "immediately": false, "reason": "Customer moving to another provider" }
```

**What happens**

| `immediately` | Result |
|---|---|
| `false` | Status stays the same, `cancelAtPeriodEnd` becomes `true`. Event `CANCEL_SCHEDULED`, ActivityLog `subscription.cancel_scheduled` |
| `true` | `status` becomes `CANCELED`, `canceledAt` is set, `nextBillingAt` becomes `null`. Event `CANCELED`, ActivityLog `subscription.cancel` |

**Response `200 OK`**: the updated [subscription object](#subscription-object), message `Subscription cancellation processed`.

**Errors**

| Status | Code | When |
|---|---|---|
| 404 | `SUBSCRIPTION_NOT_FOUND` | |
| 409 | `SUBSCRIPTION_ALREADY_ENDED` | Already `CANCELED` or `EXPIRED` |
| 409 | `INVALID_SUBSCRIPTION_STATE` | It is `PAUSED` and `immediately` is not `true` |

---

### POST /subscriptions/:id/pause

Stops billing until resumed.

**Access:** OWNER, ADMIN

**Params:** `id`: subscription id

**Body:** none

**What happens:** `status` becomes `PAUSED`, `pausedAt` is set, `nextBillingAt` becomes `null`. Event `PAUSED`, ActivityLog `subscription.pause`.

**Response `200 OK`**: the updated [subscription object](#subscription-object).

**Errors:** `404 SUBSCRIPTION_NOT_FOUND` · `409 INVALID_SUBSCRIPTION_STATE` (only `ACTIVE` or `TRIALING` can be paused).

---

### POST /subscriptions/:id/resume

Restarts a paused subscription with a fresh period from now.

**Access:** OWNER, ADMIN

**Params:** `id`: subscription id

**Body:** none

**What happens:** `status` becomes `ACTIVE`, `pausedAt` and `trialEnd` are cleared. A new period starts now: `currentPeriodStart` is now, and `currentPeriodEnd` and `nextBillingAt` are now plus one interval. `billingAnchorDay` becomes today's day in the merchant's timezone. `startDate` is not changed. Event `RESUMED`, ActivityLog `subscription.resume`.

**Response `200 OK`**: the updated [subscription object](#subscription-object).

**Errors:** `404 SUBSCRIPTION_NOT_FOUND` · `409 INVALID_SUBSCRIPTION_STATE` (only `PAUSED` can be resumed).

---

## Invoices

A bill for one subscription period. Invoices are created by the billing job (not built yet), never through the API. Once `OPEN`, an invoice's lines, amounts and customer details never change; only its status, `amountPaid`, `pdfKey` and the paid and void times do.

All invoice endpoints need **Login** and **Merchant** (`Authorization` and `X-Merchant-Id`).

### Invoice object

```json
{
  "id": "cm5inv0001",
  "merchantId": "cm5mer0001",
  "customerId": "cm5cus0001",
  "subscriptionId": "cm5sub0001",
  "number": "ACME-2027-0001",
  "status": "OPEN",
  "periodStart": "2027-01-02T18:00:00.000Z",
  "periodEnd": "2027-02-02T18:00:00.000Z",
  "currency": "BDT",
  "subtotal": "2500.00",
  "vatRate": "15.00",
  "vatAmount": "375.00",
  "total": "2875.00",
  "amountPaid": "0.00",
  "amountDue": "2875.00",
  "billToName": "Karim Traders",
  "billToEmail": "billing@karim.com.bd",
  "billToCompany": "Karim Traders Ltd",
  "billToAddress": "Agrabad, Chattogram",
  "billToVatNumber": null,
  "payToken": "3f9c1a52-8d0e-4c4b-9b8e-2f1d6a7c5e10",
  "pdfKey": "invoices/cm5mer0001/cm5inv0001/issued.pdf",
  "dueDate": "2027-01-09T18:00:00.000Z",
  "issuedAt": "2027-01-02T18:00:00.000Z",
  "paidAt": null,
  "voidedAt": null,
  "voidReason": null,
  "lineItems": [
    {
      "id": "cm5lin0001",
      "merchantId": "cm5mer0001",
      "invoiceId": "cm5inv0001",
      "description": "Pro Monthly (3 Jan 2027 - 3 Feb 2027)",
      "quantity": 1,
      "unitAmount": "2500.00",
      "amount": "2500.00",
      "sortOrder": 0,
      "createdAt": "2027-01-02T18:00:00.000Z"
    }
  ],
  "createdAt": "2027-01-02T18:00:00.000Z",
  "updatedAt": "2027-01-02T18:00:00.000Z"
}
```

| Field | Meaning |
|---|---|
| `number` | `<invoicePrefix>-<year>-<sequence>`, unique per merchant, with no gaps |
| `vatAmount` | `subtotal` × `vatRate` / 100, rounded half up to 2 decimals. `vatRate` is copied from the merchant when the invoice is created |
| `amountDue` | `total` − `amountPaid`. `"0.00"` when `VOID` |
| `billTo*` | The customer's details copied when the invoice was created, so later edits to the customer don't change it |
| `payToken` | Identifies the invoice in the public pay link |
| `pdfKey` | Where the PDF is stored in Vercel Blob. `null` until the PDF has been generated and stored once |

---

### GET /invoices

Newest first (by `issuedAt`, then `number`).

**Access:** Any member

**Query**

| Field | Type | Notes |
|---|---|---|
| `page`, `limit` | number | See [Paging](#paging) |
| `status` | string | One [`InvoiceStatus`](#enums) |
| `customerId`, `subscriptionId` | string | |
| `search` | string | Matches the invoice number, customer name or email. 1–100 characters |
| `from`, `to` | string | `YYYY-MM-DD` on `issuedAt`, whole days in the merchant's timezone, both inclusive. `from` must not be after `to` |

**Response `200 OK`**: a list of [invoice objects](#invoice-object) with `meta`. Message `"Invoices retrieved successfully"`.

---

### GET /invoices/:id

**Access:** Any member

**Response `200 OK`**: one [invoice object](#invoice-object). Message `"Invoice retrieved successfully"`.

**Errors:** `404 INVOICE_NOT_FOUND`.

---

### GET /invoices/:id/pdf

Downloads the invoice as an A4 PDF.

**Access:** Any member

**Response `200 OK`**: the file itself, not JSON.

| Header | Value |
|---|---|
| `Content-Type` | `application/pdf` |
| `Content-Disposition` | `attachment; filename="ACME-2027-0001.pdf"` |
| `Cache-Control` | `private, no-store` |

How it works:

- The PDF shows the seller (merchant name, address, email, phone, VAT/BIN), the invoice number, issue date, due date and period, the bill-to details, the line items, subtotal, VAT and total. Dates are in the merchant's timezone.
- It shows nothing that changes after issue, such as status or amount paid, so a stored copy never goes stale. A `VOID` invoice is the exception: it gets its own copy, stamped VOID.
- The first download renders the PDF, saves it in the private Vercel Blob store at `invoices/<merchantId>/<invoiceId>/issued.pdf` (or `void.pdf`), and records that path in `pdfKey`. Later downloads read the stored copy.
- The merchant details are read when the PDF is first generated. Changing the merchant's address later does not change a PDF that is already stored.
- If Blob storage is not configured, or a storage call fails, the PDF is rendered fresh and still returned.
- The built-in font covers Latin text only. Characters it cannot draw, such as Bangla, print as `?`.

**Errors:** `404 INVOICE_NOT_FOUND` · `409 INVOICE_NOT_ISSUED` (a `DRAFT` invoice).

---

### POST /invoices/:id/send

Emails the invoice to `billToEmail` with the PDF attached. The email has the total, amount due and due date, plus a pay link `<PAY_PAGE_URL>/<payToken>` when something is still owed and `PAY_PAGE_URL` is set.

**Access:** OWNER, ADMIN

**Body:** none.

**Response `200 OK`**

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Invoice sent successfully",
  "data": { "sentTo": "billing@karim.com.bd" }
}
```

**Errors:** `404 INVOICE_NOT_FOUND` · `409 INVOICE_NOT_SENDABLE` (`DRAFT` or `VOID`) · `502 EMAIL_FAILED`.

---

### POST /invoices/:id/void

Voids an invoice that nothing has been paid on. Writes an ActivityLog entry (`invoice.void`).

**Access:** OWNER, ADMIN

**Body** (unknown fields are rejected)

| Field | Type | Required | Rules |
|---|---|---|---|
| `reason` | string | yes | 3–500 characters |

```json
{ "reason": "Issued to the wrong customer" }
```

**Response `200 OK`**: the updated [invoice object](#invoice-object), with `status: "VOID"`, `amountDue: "0.00"`, `voidedAt` and `voidReason`. Message `"Invoice voided successfully"`.

**Errors:** `404 INVOICE_NOT_FOUND` · `409 INVOICE_NOT_VOIDABLE` (only an `OPEN` or `OVERDUE` invoice with `amountPaid` 0 can be voided).

---

## Payments

Money received against invoices. Only Stripe checkout (test mode) works today. Manual payments and SSLCommerz are [not built yet](#not-reachable-yet).

Both endpoints need **Login** and **Merchant** (`Authorization` and `X-Merchant-Id`).

**Access:** OWNER, ADMIN

### Payment object

```json
{
  "id": "cm5pay0001",
  "invoiceId": "cm5inv0001",
  "invoice": { "id": "cm5inv0001", "number": "ACME-2027-0001", "status": "PAID" },
  "amount": "2875.00",
  "currency": "BDT",
  "method": null,
  "gateway": "STRIPE",
  "status": "SUCCEEDED",
  "gatewayTxnId": "pi_3Q...",
  "gatewaySessionId": "cs_test_a1...",
  "reference": null,
  "note": null,
  "failureReason": null,
  "paidAt": "2027-01-05T08:00:00.000Z",
  "createdAt": "2027-01-05T07:58:00.000Z",
  "updatedAt": "2027-01-05T08:00:00.000Z"
}
```

`method` is `null` for Stripe payments today: the webhook does not record which method the customer used. `paidAt` is the time of the Stripe event.

`failureReason` is set when `status` is `FAILED`, for example `CHECKOUT_SESSION_EXPIRED`, `INVOICE_BALANCE_CHANGED` or `STRIPE_ASYNC_PAYMENT_FAILED`.

---

### GET /payments

Payment history, newest first.

**Query**

| Field | Type | Notes |
|---|---|---|
| `page`, `limit` | number | See [Paging](#paging) |
| `status` | string | `PENDING`, `SUCCEEDED`, `FAILED`, `REFUNDED` |
| `gateway` | string | `MANUAL`, `SSLCOMMERZ`, `STRIPE` |
| `method` | string | `CARD`, `BKASH`, `NAGAD`, `BANK_TRANSFER`, `CASH`, `CHEQUE` |
| `invoiceId` | string | Payments for one invoice |
| `search` | string | Matches `reference`, `gatewayTxnId`, `gatewaySessionId` or the invoice number. 1–100 characters |
| `from`, `to` | string | `YYYY-MM-DD`, whole days in the merchant's timezone, on `createdAt` |

**Response `200 OK`**: a list of [payment objects](#payment-object) with `meta`. Message `"Payments retrieved successfully"`.

**Errors:** `400 INVALID_DATE_RANGE` (`from` is after `to`).

---

### POST /invoices/:id/pay-link

Creates a Stripe Checkout session for what is still owed on an invoice and returns the URL to send the customer to. The amount and currency come from the stored invoice: `total` − `amountPaid`.

Calling it again for the same invoice returns the same open session instead of creating a second one. If the session has expired, a new one is created. If a partial payment changed the balance, the old attempt is marked `FAILED` (`INVOICE_BALANCE_CHANGED`) and a new one is created for the new balance.

**Headers**

| Header | Required | Notes |
|---|---|---|
| `Idempotency-Key` | no | 1–255 visible ASCII characters. Repeating a key returns the same payment attempt. A key belongs to one invoice |

**Body:** none.

**Response `200 OK`**

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Payment link created",
  "data": {
    "payment": { "id": "cm5pay0001", "status": "PENDING" },
    "checkout": {
      "redirectUrl": "https://checkout.stripe.com/c/pay/cs_test_a1...",
      "sessionId": "cs_test_a1..."
    }
  }
}
```

The payment is settled later by the [Stripe webhook](#post-webhooksstripe), not by this call.

**Errors**

| Status | Code | When |
|---|---|---|
| 400 | – | Invalid `Idempotency-Key` |
| 404 | `INVOICE_NOT_FOUND` | No such invoice in this merchant |
| 409 | `INVOICE_NOT_PAYABLE` | Invoice is not `OPEN`, `PARTIALLY_PAID` or `OVERDUE`, or nothing is owed |
| 409 | `INVOICE_BALANCE_CHANGED` | The balance changed while an attempt was pending. Ask again |
| 409 | `IDEMPOTENCY_KEY_CONFLICT` | The key was used for another invoice or gateway |
| 409 | `PAYMENT_ALREADY_COMPLETED` | That attempt already succeeded or was refunded |
| 409 | `PAYMENT_PROCESSING` | Stripe already took the money and the webhook has not arrived yet |
| 409 | `CHECKOUT_SESSION_EXPIRED` | The session for this `Idempotency-Key` expired. Use a new key |
| 409 | `CHECKOUT_SESSION_UNAVAILABLE` | A new session could not be created. Try again |
| 502 | `PAYMENT_GATEWAY_ERROR`, `PAYMENT_GATEWAY_MISMATCH` | Stripe failed, or returned a session that does not match the stored payment |
| 503 | `PAYMENT_GATEWAY_UNAVAILABLE` | Stripe is not configured on this server (`STRIPE_*` variables) |

> Invoices are not created by any endpoint yet (the billing job is not built), so this only works on invoices created in tests or seed data.

---

## Webhooks

### POST /webhooks/stripe

Receives Stripe events. Called by Stripe, not by the frontend.

**Access:** Public. Checked with the `Stripe-Signature` header. Limited to 300 requests per minute.

**Body:** the raw JSON Stripe sends. This route reads the raw bytes, so it is mounted before the JSON parser.

Only test-mode events are accepted. The handled events are `checkout.session.completed`, `checkout.session.async_payment_succeeded` and `checkout.session.async_payment_failed`. For those, the server fetches the session from Stripe again before trusting it, then in one transaction:

- stores the event once in `WebhookEvent` (a repeated event id is ignored),
- marks the payment `SUCCEEDED` or `FAILED`,
- on success, adds the amount to the invoice: `PAID` when fully paid, otherwise `PARTIALLY_PAID`,
- if the invoice is now `PAID` and its subscription is `PAST_DUE` with no other unpaid invoices, sets the subscription back to `ACTIVE`,
- queues a receipt email (a `Notification` row), which is sent after the transaction commits.

Other event types are accepted and ignored.

**Response `200 OK`**

```json
{ "success": true, "statusCode": 200, "message": "Webhook received", "data": { "received": true } }
```

`data` also has `"ignored": true` for an event type that is not handled, or `"duplicate": true` for an event already processed.

**Errors**

| Status | Code | When |
|---|---|---|
| 400 | `RAW_BODY_REQUIRED` | The body was parsed before reaching the route |
| 400 | `INVALID_WEBHOOK_SIGNATURE` | Missing or wrong `Stripe-Signature` |
| 400 | `LIVE_MODE_NOT_SUPPORTED` | A live-mode event |
| 400 | `INVALID_GATEWAY_RESPONSE` | The event has no Checkout Session |
| 429 | `RATE_LIMITED` | More than 300 requests in a minute. This one error uses a different shape: `{ "success": false, "error": { "code": "RATE_LIMITED", "message": "..." } }` |
| 500 | `WEBHOOK_PROCESSING_FAILED` | Saving failed and everything was rolled back. Stripe retries |
| 502 | `PAYMENT_GATEWAY_ERROR` | Could not fetch the session from Stripe |
| 503 | `PAYMENT_GATEWAY_UNAVAILABLE` | Stripe is not configured on this server |

---

## Analytics

Read-only figures for the merchant dashboard.

All analytics endpoints need **Login** and **Merchant** (`Authorization` and `X-Merchant-Id`).

**Access:** OWNER, ADMIN

How the numbers are calculated:

- **"Now"** comes from the simulation clock for sandbox merchants, otherwise the real time. `asOf` in every response shows the time used.
- **Months** are calendar months in the merchant's timezone (`Asia/Dhaka` by default), written `"2026-12"`.
- **MRR** (monthly recurring revenue) is the sum of the monthly value of every `ACTIVE` or `PAST_DUE` subscription. Trials and paused subscriptions are not counted. Each price is turned into a monthly value: `MONTH` × 3 at 3000 is 1000, `YEAR` at 12000 is 1000, `WEEK` × 52 / 12, `DAY` × 365 / 12. Only the total is rounded.
- **Currency:** money figures cover one currency. The `currency` query parameter picks it, and the default is the merchant's `defaultCurrency`. Subscription counts cover every currency.

---

### GET /analytics/summary

The dashboard header numbers.

**Query**

| Field | Type | Notes |
|---|---|---|
| `currency` | string | 3 letters. Default: the merchant's currency |

**Response `200 OK`**

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Summary retrieved successfully",
  "data": {
    "asOf": "2026-12-23T06:00:00.000Z",
    "currency": "BDT",
    "mrr": "182500.00",
    "arr": "2190000.00",
    "activeSubscriptions": 73,
    "trialing": 9,
    "pastDue": 4,
    "paused": 2,
    "newThisMonth": 11,
    "canceledThisMonth": 2,
    "renewalsNext30Days": 41,
    "overdueInvoices": 5,
    "overdueAmount": "11500.00"
  }
}
```

| Field | Meaning |
|---|---|
| `mrr` | Current MRR in `currency` |
| `arr` | `mrr` × 12 |
| `activeSubscriptions`, `trialing`, `pastDue`, `paused` | Subscriptions in each status now |
| `newThisMonth` | Subscriptions created this calendar month |
| `canceledThisMonth` | Subscriptions canceled this calendar month |
| `renewalsNext30Days` | `TRIALING`, `ACTIVE` or `PAST_DUE` subscriptions that bill in the next 30 days and are not set to cancel at period end |
| `overdueInvoices` | `OVERDUE` invoices in `currency` |
| `overdueAmount` | What is still unpaid on them (`total` − `amountPaid`) |

---

### GET /analytics/mrr

MRR at the end of each month, oldest first. The current month shows MRR as of now. Past months are rebuilt from each subscription's event history, using the subscription's current price.

**Query**

| Field | Type | Notes |
|---|---|---|
| `months` | number | 1–24. Default 12. Includes the current month |
| `currency` | string | 3 letters. Default: the merchant's currency |

**Response `200 OK`**

```json
{
  "success": true,
  "statusCode": 200,
  "message": "MRR retrieved successfully",
  "data": {
    "asOf": "2026-12-23T06:00:00.000Z",
    "currency": "BDT",
    "months": [
      { "month": "2026-10", "mrr": "3000.00", "activeSubscriptions": 2 },
      { "month": "2026-11", "mrr": "4000.00", "activeSubscriptions": 3 },
      { "month": "2026-12", "mrr": "3500.00", "activeSubscriptions": 2 }
    ]
  }
}
```

`activeSubscriptions` counts `ACTIVE` and `PAST_DUE` subscriptions at that point, in every currency.

---

### GET /analytics/churn

Cancellations and churn rate for each month, oldest first.

**Query**: same as [GET /analytics/mrr](#get-analyticsmrr).

**Response `200 OK`**

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Churn retrieved successfully",
  "data": {
    "asOf": "2026-12-23T06:00:00.000Z",
    "currency": "BDT",
    "months": [
      { "month": "2026-11", "startingSubscriptions": 2, "newSubscriptions": 1, "cancellations": 0, "churned": 0, "churnRate": "0.00", "churnedMrr": "0.00" },
      { "month": "2026-12", "startingSubscriptions": 3, "newSubscriptions": 1, "cancellations": 1, "churned": 1, "churnRate": "33.33", "churnedMrr": "500.00" }
    ]
  }
}
```

| Field | Meaning |
|---|---|
| `startingSubscriptions` | Subscriptions that were `ACTIVE`, `PAST_DUE` or `PAUSED` when the month began |
| `newSubscriptions` | Subscriptions created in the month |
| `cancellations` | Every cancellation in the month, trials included |
| `churned` | Subscriptions that went from `ACTIVE`, `PAST_DUE` or `PAUSED` to `CANCELED` or `EXPIRED` in the month |
| `churnRate` | `churned` / `startingSubscriptions` × 100, as a percentage string with two decimals. `null` when `startingSubscriptions` is 0 |
| `churnedMrr` | The monthly value of the churned subscriptions in `currency` |

---

### GET /analytics/renewals

Subscriptions that will bill in the next few days, soonest first: the dashboard's "upcoming renewals" list.

**Query**

| Field | Type | Notes |
|---|---|---|
| `days` | number | 1–90. Default 30 |
| `page`, `limit` | number | See [Paging](#paging) |

Includes `TRIALING`, `ACTIVE` and `PAST_DUE` subscriptions whose `nextBillingAt` falls between now and now + `days`, except those set to cancel at period end.

**Response `200 OK`**

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Upcoming renewals retrieved successfully",
  "data": [
    {
      "id": "cm5sub0001",
      "status": "ACTIVE",
      "amount": "2500.00",
      "currency": "BDT",
      "interval": "MONTH",
      "intervalCount": 1,
      "nextBillingAt": "2026-12-28T06:00:00.000Z",
      "trialEnd": null,
      "customer": { "id": "cm5cus0001", "name": "Karim Traders", "email": "billing@karim.com.bd" },
      "plan": { "id": "cm5pln0001", "name": "Pro Monthly" }
    }
  ],
  "meta": { "page": 1, "limit": 20, "total": 41, "totalPages": 3 }
}
```

---

## Not reachable yet

### In the design document, not built

| Method | Endpoint | Purpose |
|---|---|---|
| POST | /invoices/:id/payments | Record a manual payment (bank transfer, cash, cheque) |
| GET / PUT | /gateways/:gateway | View or save gateway credentials |
| POST | /webhooks/sslcommerz | SSLCommerz callback (IPN) |
| POST | /subscriptions/:id/change-plan | Switch plan from the next period |
| GET / POST | /simulation/clock | Read or move the simulated date |
| POST | /simulation/run-billing | Run the billing job now for this merchant |
| GET | /activity | Activity log |
| – | Accept invitation | No endpoint yet for the link sent by [POST /members](#post-members) |
| – | Hosted pay page | Public page where a customer pays one invoice without logging in |

---

## API reference pages

| Path | What it is |
|---|---|
| `GET /openapi.json` | OpenAPI 3.1 spec of the API |
| `GET /docs` | Interactive API reference (Scalar) built from that spec |

These are served at the root, not under `/api/v1`.

---

## Enums

| Enum | Values |
|---|---|
| `MerchantRole` | `OWNER`, `ADMIN` |
| `PlatformRole` | `USER`, `PLATFORM_ADMIN` |
| `InvitationStatus` | `PENDING`, `ACCEPTED`, `EXPIRED`, `REVOKED` |
| `BillingInterval` | `DAY`, `WEEK`, `MONTH`, `YEAR` |
| `SubscriptionStatus` | `TRIALING`, `ACTIVE`, `PAST_DUE`, `PAUSED`, `CANCELED`, `EXPIRED` |
| `SubscriptionEventType` | `CREATED`, `TRIAL_STARTED`, `TRIAL_ENDED`, `ACTIVATED`, `RENEWED`, `PAST_DUE`, `PAUSED`, `RESUMED`, `PLAN_CHANGED`, `CANCEL_SCHEDULED`, `CANCELED`, `EXPIRED` |
| `InvoiceStatus` | `DRAFT`, `OPEN`, `PARTIALLY_PAID`, `PAID`, `OVERDUE`, `VOID` |
| `PaymentStatus` | `PENDING`, `SUCCEEDED`, `FAILED`, `REFUNDED` |
| `PaymentGateway` | `MANUAL`, `SSLCOMMERZ`, `STRIPE` |
| `PaymentMethod` | `CARD`, `BKASH`, `NAGAD`, `BANK_TRANSFER`, `CASH`, `CHEQUE` |

### Subscription status changes available today

```
create ──► TRIALING ──┐
       └─► ACTIVE ◄───┼── resume ── PAUSED
                      │               ▲
   TRIALING / ACTIVE ─┴── pause ──────┘
   any except CANCELED / EXPIRED ── cancel (immediately) ──► CANCELED
```

A `PAST_DUE` subscription goes back to `ACTIVE` when the [Stripe webhook](#post-webhooksstripe) settles its last unpaid invoice. Nothing sets `PAST_DUE` yet, though. That, `EXPIRED`, and the move from `TRIALING` to `ACTIVE` when a trial ends will come from the billing job, which isn't built yet.
