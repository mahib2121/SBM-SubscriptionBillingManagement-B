import config from '../app/config'
import type { IAiSource, IReadOnlyToolSpec } from './ai.interface'

const SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,100}$/
const MAX_LIST_LIMIT = 25
const DEFAULT_LIST_LIMIT = 10

/**
 * Strictly read-only GET tool registry (21 endpoints).
 * No Prisma imports and no POST/PATCH/PUT/DELETE operations exist here.
 */
export const READ_ONLY_TOOLS: readonly IReadOnlyToolSpec[] = [
  {
    name: 'get_my_profile',
    description: 'Get the currently logged-in user profile and merchant memberships.',
    label: 'Account Profile',
    pathTemplate: '/auth/me',
    hrefTemplate: '/dashboard',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'get_merchant_settings',
    description: 'Get the active business/merchant profile, currency, timezone, VAT rate, and invoice settings.',
    label: 'Merchant Settings',
    pathTemplate: '/merchant',
    hrefTemplate: '/settings/merchant',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'list_team_members',
    description: 'List team members (owners and admins) of the active business.',
    label: 'Team Settings',
    pathTemplate: '/members',
    hrefTemplate: '/settings/team',
    parameters: {
      type: 'OBJECT',
      properties: {
        search: { type: 'STRING', description: 'Optional name or email filter' },
        role: { type: 'STRING', enum: ['OWNER', 'ADMIN'], description: 'Filter by role' },
        limit: { type: 'INTEGER', description: 'Max records (1-25, default 10)' },
      },
    },
    queryParams: ['search', 'role', 'limit'],
  },
  {
    name: 'list_products',
    description: 'List products the business sells.',
    label: 'Products',
    pathTemplate: '/products',
    hrefTemplate: '/products',
    parameters: {
      type: 'OBJECT',
      properties: {
        search: { type: 'STRING', description: 'Filter by product name' },
        status: { type: 'STRING', enum: ['active', 'archived'] },
        limit: { type: 'INTEGER', description: 'Max records (1-25, default 10)' },
      },
    },
    queryParams: ['search', 'status', 'limit'],
  },
  {
    name: 'get_product_detail',
    description: 'Get details of a single product including its plans.',
    label: 'Product Detail',
    pathTemplate: '/products/:id',
    hrefTemplate: '/products/:id',
    parameters: {
      type: 'OBJECT',
      properties: {
        id: { type: 'STRING', description: 'Product ID' },
      },
      required: ['id'],
    },
    pathParams: ['id'],
  },
  {
    name: 'list_plans',
    description: 'List pricing plans (price, currency, billing interval, trial days, setup fee).',
    label: 'Plans',
    pathTemplate: '/plans',
    hrefTemplate: '/plans',
    parameters: {
      type: 'OBJECT',
      properties: {
        search: { type: 'STRING', description: 'Filter by plan name' },
        status: { type: 'STRING', enum: ['active', 'archived'] },
        productId: { type: 'STRING', description: 'Filter by product ID' },
        interval: { type: 'STRING', enum: ['DAY', 'WEEK', 'MONTH', 'YEAR'] },
        limit: { type: 'INTEGER', description: 'Max records (1-25, default 10)' },
      },
    },
    queryParams: ['search', 'status', 'productId', 'interval', 'limit'],
  },
  {
    name: 'get_plan_detail',
    description: 'Get details of a single plan and its active subscription count.',
    label: 'Plan Detail',
    pathTemplate: '/plans/:id',
    hrefTemplate: '/plans/:id',
    parameters: {
      type: 'OBJECT',
      properties: {
        id: { type: 'STRING', description: 'Plan ID' },
      },
      required: ['id'],
    },
    pathParams: ['id'],
  },
  {
    name: 'list_customers',
    description: 'List customers of the active business.',
    label: 'Customers',
    pathTemplate: '/customers',
    hrefTemplate: '/customers',
    parameters: {
      type: 'OBJECT',
      properties: {
        search: { type: 'STRING', description: 'Match name, email, or company' },
        limit: { type: 'INTEGER', description: 'Max records (1-25, default 10)' },
      },
    },
    queryParams: ['search', 'limit'],
  },
  {
    name: 'get_customer_detail',
    description: 'Get details of a single customer and counts of subscriptions and invoices.',
    label: 'Customer Detail',
    pathTemplate: '/customers/:id',
    hrefTemplate: '/customers/:id',
    parameters: {
      type: 'OBJECT',
      properties: {
        id: { type: 'STRING', description: 'Customer ID' },
      },
      required: ['id'],
    },
    pathParams: ['id'],
  },
  {
    name: 'get_customer_subscriptions',
    description: 'Get all subscriptions belonging to one customer.',
    label: 'Customer Subscriptions',
    pathTemplate: '/customers/:id/subscriptions',
    hrefTemplate: '/customers/:id',
    parameters: {
      type: 'OBJECT',
      properties: {
        id: { type: 'STRING', description: 'Customer ID' },
      },
      required: ['id'],
    },
    pathParams: ['id'],
  },
  {
    name: 'list_subscriptions',
    description: 'List subscriptions with optional status or customer filter.',
    label: 'Subscriptions',
    pathTemplate: '/subscriptions',
    hrefTemplate: '/subscriptions',
    parameters: {
      type: 'OBJECT',
      properties: {
        status: {
          type: 'STRING',
          enum: ['TRIALING', 'ACTIVE', 'PAST_DUE', 'PAUSED', 'CANCELED', 'EXPIRED'],
        },
        customerId: { type: 'STRING', description: 'Optional customer ID filter' },
        limit: { type: 'INTEGER', description: 'Max records (1-25, default 10)' },
      },
    },
    queryParams: ['status', 'customerId', 'limit'],
  },
  {
    name: 'get_subscription_detail',
    description: 'Get full details of one subscription including events and invoices.',
    label: 'Subscription Detail',
    pathTemplate: '/subscriptions/:id',
    hrefTemplate: '/subscriptions/:id',
    parameters: {
      type: 'OBJECT',
      properties: {
        id: { type: 'STRING', description: 'Subscription ID' },
      },
      required: ['id'],
    },
    pathParams: ['id'],
  },
  {
    name: 'list_invoices',
    description: 'List invoices filtered by status, customer, subscription, search, or issue date range.',
    label: 'Invoices',
    pathTemplate: '/invoices',
    hrefTemplate: '/invoices',
    parameters: {
      type: 'OBJECT',
      properties: {
        status: {
          type: 'STRING',
          enum: ['DRAFT', 'OPEN', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'VOID'],
        },
        customerId: { type: 'STRING' },
        subscriptionId: { type: 'STRING' },
        search: { type: 'STRING', description: 'Invoice number, customer name, or email' },
        from: { type: 'STRING', description: 'Start date YYYY-MM-DD' },
        to: { type: 'STRING', description: 'End date YYYY-MM-DD' },
        limit: { type: 'INTEGER', description: 'Max records (1-25, default 10)' },
      },
    },
    queryParams: ['status', 'customerId', 'subscriptionId', 'search', 'from', 'to', 'limit'],
  },
  {
    name: 'get_invoice_detail',
    description: 'Get details of a single invoice including line items, totals, VAT, and amount due.',
    label: 'Invoice Detail',
    pathTemplate: '/invoices/:id',
    hrefTemplate: '/invoices/:id',
    parameters: {
      type: 'OBJECT',
      properties: {
        id: { type: 'STRING', description: 'Invoice ID' },
      },
      required: ['id'],
    },
    pathParams: ['id'],
  },
  {
    name: 'list_payments',
    description: 'List payment history with status, gateway, method, invoice, search, or date filters.',
    label: 'Payments',
    pathTemplate: '/payments',
    hrefTemplate: '/payments',
    parameters: {
      type: 'OBJECT',
      properties: {
        status: { type: 'STRING', enum: ['PENDING', 'SUCCEEDED', 'FAILED', 'REFUNDED'] },
        gateway: { type: 'STRING', enum: ['MANUAL', 'SSLCOMMERZ', 'STRIPE'] },
        method: { type: 'STRING', enum: ['CARD', 'BKASH', 'NAGAD', 'BANK_TRANSFER', 'CASH', 'CHEQUE'] },
        invoiceId: { type: 'STRING' },
        search: { type: 'STRING' },
        from: { type: 'STRING', description: 'YYYY-MM-DD' },
        to: { type: 'STRING', description: 'YYYY-MM-DD' },
        limit: { type: 'INTEGER', description: 'Max records (1-25, default 10)' },
      },
    },
    queryParams: ['status', 'gateway', 'method', 'invoiceId', 'search', 'from', 'to', 'limit'],
  },
  {
    name: 'get_analytics_summary',
    description: 'Get dashboard summary numbers: MRR, ARR, active/trialing/pastDue/paused counts, new & canceled this month, upcoming renewals, and overdue total.',
    label: 'Dashboard Summary',
    pathTemplate: '/analytics/summary',
    hrefTemplate: '/dashboard',
    parameters: {
      type: 'OBJECT',
      properties: {
        currency: { type: 'STRING', description: '3-letter currency code e.g. BDT or USD' },
      },
    },
    queryParams: ['currency'],
  },
  {
    name: 'get_mrr_trend',
    description: 'Get monthly recurring revenue (MRR) trend over recent months.',
    label: 'MRR Analytics',
    pathTemplate: '/analytics/mrr',
    hrefTemplate: '/dashboard',
    parameters: {
      type: 'OBJECT',
      properties: {
        months: { type: 'INTEGER', description: 'Number of months (1-24, default 6)' },
        currency: { type: 'STRING', description: '3-letter currency code e.g. BDT or USD' },
      },
    },
    queryParams: ['months', 'currency'],
  },
  {
    name: 'get_churn_metrics',
    description: 'Get cancellations, churn count, churn rate, and churned MRR by month.',
    label: 'Churn Analytics',
    pathTemplate: '/analytics/churn',
    hrefTemplate: '/dashboard',
    parameters: {
      type: 'OBJECT',
      properties: {
        months: { type: 'INTEGER', description: 'Number of months (1-24, default 6)' },
        currency: { type: 'STRING', description: '3-letter currency code e.g. BDT or USD' },
      },
    },
    queryParams: ['months', 'currency'],
  },
  {
    name: 'get_upcoming_renewals',
    description: 'Get subscriptions that are scheduled to renew soon.',
    label: 'Upcoming Renewals',
    pathTemplate: '/analytics/renewals',
    hrefTemplate: '/dashboard',
    parameters: {
      type: 'OBJECT',
      properties: {
        days: { type: 'INTEGER', description: 'Days ahead to look (1-90, default 30)' },
        limit: { type: 'INTEGER', description: 'Max records (1-25, default 10)' },
      },
    },
    queryParams: ['days', 'limit'],
  },
  {
    name: 'list_activity_logs',
    description: 'List recent audit activity log entries (who changed what and when).',
    label: 'Activity Log',
    pathTemplate: '/activity',
    hrefTemplate: '/activity',
    parameters: {
      type: 'OBJECT',
      properties: {
        entityType: { type: 'STRING', description: 'e.g. Merchant, Member, Plan, Customer, Subscription, Invoice, Payment' },
        action: { type: 'STRING', description: 'e.g. invoice.void, payment.record_manual' },
        from: { type: 'STRING', description: 'YYYY-MM-DD' },
        to: { type: 'STRING', description: 'YYYY-MM-DD' },
        limit: { type: 'INTEGER', description: 'Max records (1-25, default 10)' },
      },
    },
    queryParams: ['entityType', 'action', 'from', 'to', 'limit'],
  },
  {
    name: 'get_simulation_clock',
    description: 'Get the sandbox simulation clock time and whether time simulation is active.',
    label: 'Simulation Clock',
    pathTemplate: '/simulation/clock',
    hrefTemplate: '/settings/simulation',
    parameters: { type: 'OBJECT', properties: {} },
  },
] as const

const TOOL_MAP = new Map<string, IReadOnlyToolSpec>(READ_ONLY_TOOLS.map(t => [t.name, t]))

export const GEMINI_FUNCTION_DECLARATIONS = READ_ONLY_TOOLS.map(tool => ({
  name: tool.name,
  description: tool.description,
  parameters: tool.parameters,
}))

export const resolveToolRequest = (
  toolName: string,
  rawArgs: Record<string, unknown> = {},
): { spec: IReadOnlyToolSpec; pathWithQuery: string; href: string } => {
  const spec = TOOL_MAP.get(toolName)
  if (!spec) {
    throw new Error(`Unknown read-only tool: ${toolName}`)
  }

  let path = spec.pathTemplate
  let href = spec.hrefTemplate

  for (const key of spec.pathParams ?? []) {
    const rawVal = rawArgs[key]
    if (typeof rawVal !== 'string' || !SAFE_ID_PATTERN.test(rawVal.trim())) {
      throw new Error(`Invalid or missing path parameter "${key}"`)
    }
    const safeVal = encodeURIComponent(rawVal.trim())
    path = path.replace(`:${key}`, safeVal)
    href = href.replace(`:${key}`, safeVal)
  }

  const searchParams = new URLSearchParams()
  const queryKeys = spec.queryParams ?? []

  for (const key of queryKeys) {
    const val = rawArgs[key]
    if (val === undefined || val === null || val === '') continue
    if (key === 'limit') {
      const n = Number(val)
      const bounded = Number.isFinite(n)
        ? Math.min(MAX_LIST_LIMIT, Math.max(1, Math.trunc(n)))
        : DEFAULT_LIST_LIMIT
      searchParams.set('limit', String(bounded))
    } else if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
      searchParams.set(key, String(val))
    }
  }

  if (queryKeys.includes('limit') && !searchParams.has('limit')) {
    searchParams.set('limit', String(DEFAULT_LIST_LIMIT))
  }

  const qs = searchParams.toString()
  return {
    spec,
    pathWithQuery: qs ? `${path}?${qs}` : path,
    href,
  }
}

/** Strips bulky nested fields to keep Gemini free-tier token usage lean. */
const compactPayload = (value: unknown, depth = 0): unknown => {
  if (value === null || value === undefined) return undefined
  if (depth > 4) return '[...]'
  if (Array.isArray(value)) {
    return value.slice(0, MAX_LIST_LIMIT).map(item => compactPayload(item, depth + 1))
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === 'updatedAt' || k === 'deletedAt' || k === 'payToken' || k === 'pdfKey' || k === 'tokenHash') {
        continue
      }
      const next = compactPayload(v, depth + 1)
      if (next !== undefined) out[k] = next
    }
    return out
  }
  return value
}

/**
 * Executes a registered read-only GET tool over real HTTP against Express,
 * forwarding the caller's session cookie / Authorization and X-Merchant-Id
 * so Express middleware (`auth`, `checkTenant`, `checkRole`) enforces access manually.
 */
export const executeReadOnlyGetTool = async (
  toolName: string,
  args: Record<string, unknown>,
  forwardedHeaders: {
    authorization?: string
    cookie?: string
    merchantId: string
  },
): Promise<{
  source: IAiSource
  response: Record<string, unknown>
}> => {
  const { spec, pathWithQuery, href } = resolveToolRequest(toolName, args)
  const baseOrigin = process.env.VERCEL
    ? 'https://ledgerly-express-backend.vercel.app'
    : `http://127.0.0.1:${config.port}`
  const baseUrl = `${baseOrigin}/api/v1`

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Merchant-Id': forwardedHeaders.merchantId,
  }
  if (forwardedHeaders.authorization) {
    headers.Authorization = forwardedHeaders.authorization
  }
  if (forwardedHeaders.cookie) {
    headers.Cookie = forwardedHeaders.cookie
  }

  const res = await fetch(`${baseUrl}${pathWithQuery}`, {
    method: 'GET',
    headers,
    cache: 'no-store',
  })

  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>
  const source: IAiSource = {
    label: spec.label,
    endpoint: `GET ${pathWithQuery.split('?')[0]}`,
    href,
    status: res.status,
  }

  if (!res.ok) {
    return {
      source,
      response: {
        ok: false,
        status: res.status,
        code: typeof body.code === 'string' ? body.code : 'REQUEST_FAILED',
        message:
          typeof body.message === 'string'
            ? body.message
            : res.status === 403
              ? 'You do not have permission to view this information.'
              : 'Could not load this data right now.',
      },
    }
  }

  return {
    source,
    response: {
      ok: true,
      status: res.status,
      meta: body.meta ?? undefined,
      data: compactPayload(body.data),
    },
  }
}
