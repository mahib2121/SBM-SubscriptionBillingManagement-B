# API endpoints

Every endpoint the API serves today, with what it takes and what it returns.
Only routes registered in `src/app.ts` are listed: **auth**, **products**, **plans**, **customers**, **subscriptions** and **analytics**.
The other modules (invoices, payments and the rest) are still empty.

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
- [Analytics](#analytics)
  - [GET /analytics/summary](#get-analyticssummary)
  - [GET /analytics/mrr](#get-analyticsmrr)
  - [GET /analytics/churn](#get-analyticschurn)
  - [GET /analytics/renewals](#get-analyticsrenewals)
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

## Enums

| Enum | Values |
|---|---|
| `MerchantRole` | `OWNER`, `ADMIN` |
| `PlatformRole` | `USER`, `PLATFORM_ADMIN` |
| `BillingInterval` | `DAY`, `WEEK`, `MONTH`, `YEAR` |
| `SubscriptionStatus` | `TRIALING`, `ACTIVE`, `PAST_DUE`, `PAUSED`, `CANCELED`, `EXPIRED` |
| `SubscriptionEventType` | `CREATED`, `TRIAL_STARTED`, `TRIAL_ENDED`, `ACTIVATED`, `RENEWED`, `PAST_DUE`, `PAUSED`, `RESUMED`, `PLAN_CHANGED`, `CANCEL_SCHEDULED`, `CANCELED`, `EXPIRED` |

### Subscription status changes available today

```
create ──► TRIALING ──┐
       └─► ACTIVE ◄───┼── resume ── PAUSED
                      │               ▲
   TRIALING / ACTIVE ─┴── pause ──────┘
   any except CANCELED / EXPIRED ── cancel (immediately) ──► CANCELED
```

`PAST_DUE` and `EXPIRED`, and the move from `TRIALING` to `ACTIVE` when a trial ends, will come from the billing job, which isn't built yet.
