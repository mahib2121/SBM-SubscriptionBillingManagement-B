const bearerOnly = [{ bearerAuth: [] }]
const tenantAuth = [{ bearerAuth: [], merchantHeader: [] }]

const jsonContent = (schema: Record<string, unknown>, example?: unknown) => ({
  'application/json': {
    schema,
    ...(example !== undefined ? { example } : {}),
  },
})

const okResponse = (description: string, dataSchema: Record<string, unknown>, withMeta = false) => ({
  description,
  content: jsonContent({
    type: 'object',
    required: ['success', 'statusCode', 'message', 'data'],
    properties: {
      success: { type: 'boolean', example: true },
      statusCode: { type: 'integer', example: 200 },
      message: { type: 'string' },
      data: dataSchema,
      ...(withMeta ? { meta: { $ref: '#/components/schemas/PaginationMeta' } } : {}),
    },
  }),
})

const createdResponse = (description: string, dataSchema: Record<string, unknown>) => ({
  description,
  content: jsonContent({
    type: 'object',
    required: ['success', 'statusCode', 'message', 'data'],
    properties: {
      success: { type: 'boolean', example: true },
      statusCode: { type: 'integer', example: 201 },
      message: { type: 'string' },
      data: dataSchema,
    },
  }),
})

const errorRef = (description: string) => ({
  description,
  content: jsonContent({ $ref: '#/components/schemas/ErrorResponse' }),
})

const idParam = (description = 'Resource ID') => ({
  name: 'id',
  in: 'path',
  required: true,
  description,
  schema: { type: 'string', minLength: 1 },
})

const pageParams = [
  { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
  { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
]

const commonAuthErrors = {
  '400': errorRef('Validation error or missing X-Merchant-Id header (MERCHANT_ID_REQUIRED)'),
  '401': errorRef('Missing, invalid, or expired access token'),
  '403': errorRef('MERCHANT_ACCESS_DENIED or INSUFFICIENT_ROLE'),
}

export const openApiSpec = {
  openapi: '3.1.0',
  info: {
    title: 'Subscription Billing Platform API',
    version: '1.0.0',
    description:
      'Multi-tenant subscription billing API. Protected merchant routes require `Authorization: Bearer <token>` and `X-Merchant-Id: <merchantId>`. Money values are returned as two-decimal strings.',
  },
  servers: [
    {
      url: '/api/v1',
      description: 'Current server (v1)',
    },
  ],
  tags: [
    { name: 'Auth', description: 'Registration, login, tokens, and current user profile' },
    { name: 'Merchant', description: 'View and update tenant merchant settings' },
    { name: 'Members', description: 'Team membership management and invitations' },
    { name: 'Products', description: 'Catalog products' },
    { name: 'Plans', description: 'Pricing plans for products' },
    { name: 'Customers', description: 'Merchant customers and their subscriptions' },
    { name: 'Subscriptions', description: 'Subscription lifecycle management' },
    { name: 'Invoices', description: 'Invoices, their PDFs, email and void' },
    { name: 'Payments', description: 'Payment ledger, Stripe Checkout pay-links, and manual payments' },
    { name: 'Public Pay', description: 'Unauthenticated customer invoice view, PDF, and checkout' },
    { name: 'Webhooks', description: 'Inbound payment gateway webhook receivers' },
    { name: 'Simulation', description: 'Sandbox simulation clock and on-demand billing runner' },
    { name: 'Activity', description: 'Append-only tenant audit trail' },
    { name: 'Notifications', description: 'Live dashboard alerts (deadlines, renewals, recent events)' },
    { name: 'Analytics', description: 'MRR, churn, summary, and upcoming renewals' },
    { name: 'Ledgerly AI', description: 'Read-only Gemini tool-calling assistant and voice-to-text' },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Access token from POST /auth/login or POST /auth/register',
      },
      merchantHeader: {
        type: 'apiKey',
        in: 'header',
        name: 'X-Merchant-Id',
        description: 'Active merchant ID the authenticated user belongs to',
      },
    },
    schemas: {
      MerchantRole: { type: 'string', enum: ['OWNER', 'ADMIN'] },
      InvitationStatus: { type: 'string', enum: ['PENDING', 'ACCEPTED', 'EXPIRED', 'REVOKED'] },
      BillingInterval: { type: 'string', enum: ['DAY', 'WEEK', 'MONTH', 'YEAR'] },
      SubscriptionStatus: {
        type: 'string',
        enum: ['TRIALING', 'ACTIVE', 'PAST_DUE', 'PAUSED', 'CANCELED', 'EXPIRED'],
      },
      PaginationMeta: {
        type: 'object',
        properties: {
          page: { type: 'integer', example: 1 },
          limit: { type: 'integer', example: 20 },
          total: { type: 'integer', example: 42 },
          totalPages: { type: 'integer', example: 3 },
        },
      },
      ErrorResponse: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: false },
          statusCode: { type: 'integer', example: 400 },
          code: { type: 'string', example: 'MERCHANT_ID_REQUIRED' },
          message: { type: 'string', example: 'The X-Merchant-Id header is required' },
          errors: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                path: { type: 'string' },
                message: { type: 'string' },
              },
            },
          },
        },
      },
      User: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          email: { type: 'string', format: 'email' },
          name: { type: 'string' },
          phone: { type: ['string', 'null'] },
          platformRole: { type: 'string', enum: ['USER', 'PLATFORM_ADMIN'] },
          emailVerified: { type: ['string', 'null'], format: 'date-time' },
          lastLoginAt: { type: ['string', 'null'], format: 'date-time' },
          isActive: { type: 'boolean' },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      Merchant: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string', example: 'Acme BD' },
          slug: { type: 'string', example: 'acme-bd' },
          email: { type: ['string', 'null'], format: 'email' },
          phone: { type: ['string', 'null'] },
          address: { type: ['string', 'null'] },
          logoUrl: { type: ['string', 'null'], format: 'uri' },
          vatNumber: { type: ['string', 'null'] },
          defaultCurrency: { type: 'string', example: 'BDT' },
          timezone: { type: 'string', example: 'Asia/Dhaka' },
          vatRate: { type: 'string', example: '15.00' },
          invoicePrefix: { type: 'string', example: 'INV' },
          nextInvoiceSeq: { type: 'integer', example: 1 },
          invoiceDueDays: { type: 'integer', example: 7 },
          isSandbox: { type: 'boolean', example: true },
          isActive: { type: 'boolean', example: true },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      Member: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          userId: { type: 'string' },
          role: { $ref: '#/components/schemas/MerchantRole' },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
          user: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              name: { type: 'string' },
              email: { type: 'string', format: 'email' },
              phone: { type: ['string', 'null'] },
              isActive: { type: 'boolean' },
              lastLoginAt: { type: ['string', 'null'], format: 'date-time' },
            },
          },
        },
      },
      Invitation: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          merchantId: { type: 'string' },
          email: { type: 'string', format: 'email' },
          role: { $ref: '#/components/schemas/MerchantRole' },
          status: { $ref: '#/components/schemas/InvitationStatus' },
          invitedById: { type: 'string' },
          expiresAt: { type: 'string', format: 'date-time' },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      Product: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          merchantId: { type: 'string' },
          name: { type: 'string', example: 'Accounting Software' },
          description: { type: ['string', 'null'] },
          isActive: { type: 'boolean', example: true },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      Plan: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          merchantId: { type: 'string' },
          productId: { type: 'string' },
          name: { type: 'string', example: 'Pro Monthly' },
          amount: { type: 'string', example: '2500.00' },
          currency: { type: 'string', example: 'BDT' },
          interval: { $ref: '#/components/schemas/BillingInterval' },
          intervalCount: { type: 'integer', example: 1 },
          trialDays: { type: 'integer', example: 14 },
          setupFee: { type: 'string', example: '0.00' },
          isActive: { type: 'boolean', example: true },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      Customer: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          merchantId: { type: 'string' },
          name: { type: 'string', example: 'Karim Traders' },
          email: { type: 'string', format: 'email' },
          phone: { type: ['string', 'null'] },
          company: { type: ['string', 'null'] },
          billingAddress: { type: ['string', 'null'] },
          vatNumber: { type: ['string', 'null'] },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      Subscription: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          merchantId: { type: 'string' },
          customerId: { type: 'string' },
          planId: { type: 'string' },
          status: { $ref: '#/components/schemas/SubscriptionStatus' },
          amount: { type: 'string', example: '2500.00' },
          currency: { type: 'string', example: 'BDT' },
          interval: { $ref: '#/components/schemas/BillingInterval' },
          intervalCount: { type: 'integer', example: 1 },
          setupFee: { type: 'string', example: '0.00' },
          startDate: { type: 'string', format: 'date-time' },
          trialEnd: { type: ['string', 'null'], format: 'date-time' },
          currentPeriodStart: { type: 'string', format: 'date-time' },
          currentPeriodEnd: { type: 'string', format: 'date-time' },
          billingAnchorDay: { type: 'integer', example: 20 },
          nextBillingAt: { type: ['string', 'null'], format: 'date-time' },
          pendingPlanId: { type: ['string', 'null'] },
          cancelAtPeriodEnd: { type: 'boolean' },
          cancelReason: { type: ['string', 'null'] },
          canceledAt: { type: ['string', 'null'], format: 'date-time' },
          pausedAt: { type: ['string', 'null'], format: 'date-time' },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      InvoiceStatus: {
        type: 'string',
        enum: ['DRAFT', 'OPEN', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'VOID'],
      },
      InvoiceLineItem: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          description: { type: 'string', example: 'Pro Monthly (Jan 3 – Feb 3)' },
          quantity: { type: 'integer', example: 1 },
          unitAmount: { type: 'string', example: '2500.00' },
          amount: { type: 'string', example: '2500.00' },
          sortOrder: { type: 'integer', example: 0 },
        },
      },
      Invoice: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          merchantId: { type: 'string' },
          customerId: { type: 'string' },
          subscriptionId: { type: 'string' },
          number: { type: 'string', example: 'ACME-2027-0001' },
          status: { $ref: '#/components/schemas/InvoiceStatus' },
          periodStart: { type: 'string', format: 'date-time' },
          periodEnd: { type: 'string', format: 'date-time' },
          currency: { type: 'string', example: 'BDT' },
          subtotal: { type: 'string', example: '2500.00' },
          vatRate: { type: 'string', example: '15.00' },
          vatAmount: { type: 'string', example: '375.00' },
          total: { type: 'string', example: '2875.00' },
          amountPaid: { type: 'string', example: '0.00' },
          amountDue: { type: 'string', example: '2875.00', description: 'total − amountPaid; 0.00 when VOID' },
          billToName: { type: 'string' },
          billToEmail: { type: 'string' },
          billToCompany: { type: ['string', 'null'] },
          billToAddress: { type: ['string', 'null'] },
          billToVatNumber: { type: ['string', 'null'] },
          payToken: { type: 'string' },
          pdfKey: { type: ['string', 'null'], description: 'Where the PDF is stored, once it has been generated' },
          dueDate: { type: 'string', format: 'date-time' },
          issuedAt: { type: ['string', 'null'], format: 'date-time' },
          paidAt: { type: ['string', 'null'], format: 'date-time' },
          voidedAt: { type: ['string', 'null'], format: 'date-time' },
          voidReason: { type: ['string', 'null'] },
          lineItems: { type: 'array', items: { $ref: '#/components/schemas/InvoiceLineItem' } },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
    },
  },
  paths: {
    // ─── Auth ────────────────────────────────────────────────
    '/auth/register': {
      post: {
        tags: ['Auth'],
        summary: 'Register a new user',
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            required: ['name', 'email', 'password'],
            properties: {
              name: { type: 'string', minLength: 1, maxLength: 100 },
              email: { type: 'string', format: 'email' },
              password: { type: 'string', minLength: 8, maxLength: 72 },
              phone: { type: 'string', minLength: 5, maxLength: 20 },
            },
          }),
        },
        responses: {
          '201': createdResponse('User registered successfully', {
            type: 'object',
            properties: {
              user: { $ref: '#/components/schemas/User' },
              accessToken: { type: 'string' },
              refreshToken: { type: 'string' },
            },
          }),
          '400': errorRef('Validation failed'),
          '409': errorRef('Email already exists'),
        },
      },
    },
    '/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Log in and receive access and refresh tokens',
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            required: ['email', 'password'],
            properties: {
              email: { type: 'string', format: 'email' },
              password: { type: 'string', minLength: 1 },
            },
          }),
        },
        responses: {
          '200': okResponse('User logged in successfully', {
            type: 'object',
            properties: {
              user: { $ref: '#/components/schemas/User' },
              accessToken: { type: 'string' },
              refreshToken: { type: 'string' },
            },
          }),
          '400': errorRef('Validation failed'),
          '401': errorRef('Invalid email or password'),
          '403': errorRef('Account deleted or deactivated'),
        },
      },
    },
    '/auth/me': {
      get: {
        tags: ['Auth'],
        summary: 'Get current user profile and memberships',
        security: bearerOnly,
        responses: {
          '200': okResponse('User profile fetched successfully', {
            allOf: [
              { $ref: '#/components/schemas/User' },
              {
                type: 'object',
                properties: {
                  memberships: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        id: { type: 'string' },
                        role: { $ref: '#/components/schemas/MerchantRole' },
                        merchant: {
                          type: 'object',
                          properties: {
                            id: { type: 'string' },
                            name: { type: 'string' },
                            slug: { type: 'string' },
                            isActive: { type: 'boolean' },
                          },
                        },
                      },
                    },
                  },
                },
              },
            ],
          }),
          '401': errorRef('Unauthorized'),
          '404': errorRef('User not found'),
        },
      },
    },
    '/auth/refresh-token': {
      post: {
        tags: ['Auth'],
        summary: 'Rotate refresh token and issue new access token',
        requestBody: {
          required: false,
          content: jsonContent({
            type: 'object',
            properties: {
              refreshToken: { type: 'string', minLength: 1 },
            },
          }),
        },
        responses: {
          '200': okResponse('New tokens generated successfully', {
            type: 'object',
            properties: {
              accessToken: { type: 'string' },
              refreshToken: { type: 'string' },
            },
          }),
          '401': errorRef('Refresh token missing, invalid, reused, or expired'),
          '403': errorRef('Account deleted or deactivated'),
        },
      },
    },
    '/auth/logout': {
      post: {
        tags: ['Auth'],
        summary: 'Revoke refresh token and clear cookies',
        requestBody: {
          required: false,
          content: jsonContent({
            type: 'object',
            properties: {
              refreshToken: { type: 'string' },
            },
          }),
        },
        responses: {
          '200': okResponse('User logged out successfully', { type: 'null' }),
        },
      },
    },

    // ─── Merchant ────────────────────────────────────────────
    '/merchant': {
      get: {
        tags: ['Merchant'],
        summary: 'Get current merchant settings (OWNER, ADMIN)',
        security: tenantAuth,
        responses: {
          '200': okResponse('Merchant retrieved successfully', { $ref: '#/components/schemas/Merchant' }),
          ...commonAuthErrors,
          '404': errorRef('MERCHANT_NOT_FOUND'),
        },
      },
      patch: {
        tags: ['Merchant'],
        summary: 'Update merchant settings (OWNER only)',
        security: tenantAuth,
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            minProperties: 1,
            additionalProperties: false,
            properties: {
              name: { type: 'string', minLength: 1, maxLength: 200 },
              email: { type: ['string', 'null'], format: 'email', maxLength: 254 },
              phone: { type: ['string', 'null'], maxLength: 30 },
              address: { type: ['string', 'null'], maxLength: 500 },
              logoUrl: { type: ['string', 'null'], format: 'uri', maxLength: 500 },
              vatNumber: { type: ['string', 'null'], maxLength: 80 },
              defaultCurrency: { type: 'string', pattern: '^[A-Za-z]{3}$' },
              timezone: { type: 'string', minLength: 1, maxLength: 100 },
              vatRate: { type: ['number', 'string'], example: '15.00' },
              invoicePrefix: { type: 'string', minLength: 1, maxLength: 20 },
              invoiceDueDays: { type: 'integer', minimum: 0, maximum: 365 },
            },
          }),
        },
        responses: {
          '200': okResponse('Merchant updated successfully', { $ref: '#/components/schemas/Merchant' }),
          ...commonAuthErrors,
          '404': errorRef('MERCHANT_NOT_FOUND'),
        },
      },
    },

    // ─── Members ─────────────────────────────────────────────
    '/members': {
      get: {
        tags: ['Members'],
        summary: 'List team members (OWNER, ADMIN)',
        security: tenantAuth,
        parameters: [
          ...pageParams,
          { name: 'search', in: 'query', schema: { type: 'string', maxLength: 100 } },
          { name: 'role', in: 'query', schema: { $ref: '#/components/schemas/MerchantRole' } },
        ],
        responses: {
          '200': okResponse(
            'Members retrieved successfully',
            { type: 'array', items: { $ref: '#/components/schemas/Member' } },
            true,
          ),
          ...commonAuthErrors,
        },
      },
      post: {
        tags: ['Members'],
        summary: 'Invite a team member by email (OWNER only)',
        security: tenantAuth,
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            required: ['email'],
            properties: {
              email: { type: 'string', format: 'email', maxLength: 254 },
              role: { $ref: '#/components/schemas/MerchantRole', default: 'ADMIN' },
            },
          }),
        },
        responses: {
          '201': createdResponse('Invitation sent successfully', { $ref: '#/components/schemas/Invitation' }),
          ...commonAuthErrors,
          '409': errorRef('MEMBER_ALREADY_EXISTS or INVITATION_ALREADY_EXISTS'),
        },
      },
    },
    '/members/{id}': {
      patch: {
        tags: ['Members'],
        summary: 'Change a member role (OWNER only)',
        security: tenantAuth,
        parameters: [idParam('Membership ID')],
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            required: ['role'],
            additionalProperties: false,
            properties: {
              role: { $ref: '#/components/schemas/MerchantRole' },
            },
          }),
        },
        responses: {
          '200': okResponse('Member role updated successfully', { $ref: '#/components/schemas/Member' }),
          ...commonAuthErrors,
          '404': errorRef('MEMBER_NOT_FOUND'),
          '422': errorRef('LAST_OWNER_REQUIRED'),
        },
      },
      delete: {
        tags: ['Members'],
        summary: 'Remove a member from the merchant (OWNER only)',
        security: tenantAuth,
        parameters: [idParam('Membership ID')],
        responses: {
          '200': okResponse('Member removed successfully', { $ref: '#/components/schemas/Member' }),
          ...commonAuthErrors,
          '404': errorRef('MEMBER_NOT_FOUND'),
          '422': errorRef('LAST_OWNER_REQUIRED'),
        },
      },
    },

    // ─── Products ────────────────────────────────────────────
    '/products': {
      get: {
        tags: ['Products'],
        summary: 'List products (OWNER, ADMIN)',
        security: tenantAuth,
        parameters: [
          ...pageParams,
          { name: 'search', in: 'query', schema: { type: 'string', maxLength: 100 } },
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['active', 'archived'] } },
        ],
        responses: {
          '200': okResponse(
            'Products retrieved successfully',
            { type: 'array', items: { $ref: '#/components/schemas/Product' } },
            true,
          ),
          ...commonAuthErrors,
        },
      },
      post: {
        tags: ['Products'],
        summary: 'Create a product (OWNER, ADMIN)',
        security: tenantAuth,
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            required: ['name'],
            properties: {
              name: { type: 'string', minLength: 1, maxLength: 200 },
              description: { type: ['string', 'null'], maxLength: 2000 },
            },
          }),
        },
        responses: {
          '201': createdResponse('Product created successfully', { $ref: '#/components/schemas/Product' }),
          ...commonAuthErrors,
        },
      },
    },
    '/products/{id}': {
      get: {
        tags: ['Products'],
        summary: 'Get product details with plans (OWNER, ADMIN)',
        security: tenantAuth,
        parameters: [idParam('Product ID')],
        responses: {
          '200': okResponse('Product retrieved successfully', { $ref: '#/components/schemas/Product' }),
          ...commonAuthErrors,
          '404': errorRef('PRODUCT_NOT_FOUND'),
        },
      },
      patch: {
        tags: ['Products'],
        summary: 'Update a product (OWNER, ADMIN)',
        security: tenantAuth,
        parameters: [idParam('Product ID')],
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            minProperties: 1,
            additionalProperties: false,
            properties: {
              name: { type: 'string', minLength: 1, maxLength: 200 },
              description: { type: ['string', 'null'], maxLength: 2000 },
            },
          }),
        },
        responses: {
          '200': okResponse('Product updated successfully', { $ref: '#/components/schemas/Product' }),
          ...commonAuthErrors,
          '404': errorRef('PRODUCT_NOT_FOUND'),
        },
      },
      delete: {
        tags: ['Products'],
        summary: 'Archive a product and its active plans (OWNER, ADMIN)',
        security: tenantAuth,
        parameters: [idParam('Product ID')],
        responses: {
          '200': okResponse('Product archived successfully', { $ref: '#/components/schemas/Product' }),
          ...commonAuthErrors,
          '404': errorRef('PRODUCT_NOT_FOUND'),
          '409': errorRef('PRODUCT_ALREADY_ARCHIVED'),
        },
      },
    },

    // ─── Plans ───────────────────────────────────────────────
    '/plans': {
      get: {
        tags: ['Plans'],
        summary: 'List plans (OWNER, ADMIN)',
        security: tenantAuth,
        parameters: [
          ...pageParams,
          { name: 'search', in: 'query', schema: { type: 'string', maxLength: 100 } },
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['active', 'archived'] } },
          { name: 'productId', in: 'query', schema: { type: 'string' } },
          { name: 'interval', in: 'query', schema: { $ref: '#/components/schemas/BillingInterval' } },
        ],
        responses: {
          '200': okResponse(
            'Plans retrieved successfully',
            { type: 'array', items: { $ref: '#/components/schemas/Plan' } },
            true,
          ),
          ...commonAuthErrors,
        },
      },
      post: {
        tags: ['Plans'],
        summary: 'Create a plan (OWNER, ADMIN)',
        security: tenantAuth,
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            required: ['productId', 'name', 'amount'],
            properties: {
              productId: { type: 'string' },
              name: { type: 'string', minLength: 1, maxLength: 200 },
              amount: { type: ['number', 'string'], example: '2500.00' },
              currency: { type: 'string', pattern: '^[A-Za-z]{3}$' },
              interval: { $ref: '#/components/schemas/BillingInterval', default: 'MONTH' },
              intervalCount: { type: 'integer', minimum: 1, maximum: 12, default: 1 },
              trialDays: { type: 'integer', minimum: 0, maximum: 365, default: 0 },
              setupFee: { type: ['number', 'string'], default: '0' },
            },
          }),
        },
        responses: {
          '201': createdResponse('Plan created successfully', { $ref: '#/components/schemas/Plan' }),
          ...commonAuthErrors,
          '404': errorRef('PRODUCT_NOT_FOUND'),
          '422': errorRef('PRODUCT_INACTIVE'),
        },
      },
    },
    '/plans/{id}': {
      get: {
        tags: ['Plans'],
        summary: 'Get plan details with active subscription count',
        security: tenantAuth,
        parameters: [idParam('Plan ID')],
        responses: {
          '200': okResponse('Plan retrieved successfully', { $ref: '#/components/schemas/Plan' }),
          ...commonAuthErrors,
          '404': errorRef('PLAN_NOT_FOUND'),
        },
      },
      patch: {
        tags: ['Plans'],
        summary: 'Update plan editable fields (OWNER, ADMIN)',
        security: tenantAuth,
        parameters: [idParam('Plan ID')],
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            minProperties: 1,
            additionalProperties: false,
            properties: {
              name: { type: 'string', minLength: 1, maxLength: 200 },
              amount: { type: ['number', 'string'] },
              trialDays: { type: 'integer', minimum: 0, maximum: 365 },
              setupFee: { type: ['number', 'string'] },
            },
          }),
        },
        responses: {
          '200': okResponse('Plan updated successfully', { $ref: '#/components/schemas/Plan' }),
          ...commonAuthErrors,
          '404': errorRef('PLAN_NOT_FOUND'),
        },
      },
    },
    '/plans/{id}/archive': {
      post: {
        tags: ['Plans'],
        summary: 'Archive a plan (OWNER, ADMIN)',
        security: tenantAuth,
        parameters: [idParam('Plan ID')],
        responses: {
          '200': okResponse('Plan archived successfully', { $ref: '#/components/schemas/Plan' }),
          ...commonAuthErrors,
          '404': errorRef('PLAN_NOT_FOUND'),
          '409': errorRef('PLAN_ALREADY_ARCHIVED'),
        },
      },
    },

    // ─── Customers ───────────────────────────────────────────
    '/customers': {
      get: {
        tags: ['Customers'],
        summary: 'List customers',
        security: tenantAuth,
        parameters: [
          ...pageParams,
          { name: 'search', in: 'query', schema: { type: 'string', maxLength: 100 } },
        ],
        responses: {
          '200': okResponse(
            'Customers retrieved successfully',
            { type: 'array', items: { $ref: '#/components/schemas/Customer' } },
            true,
          ),
          ...commonAuthErrors,
        },
      },
      post: {
        tags: ['Customers'],
        summary: 'Create a customer (OWNER, ADMIN)',
        security: tenantAuth,
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            required: ['name', 'email'],
            properties: {
              name: { type: 'string', minLength: 1, maxLength: 160 },
              email: { type: 'string', format: 'email', maxLength: 254 },
              phone: { type: ['string', 'null'], maxLength: 30 },
              company: { type: ['string', 'null'], maxLength: 160 },
              billingAddress: { type: ['string', 'null'], maxLength: 500 },
              vatNumber: { type: ['string', 'null'], maxLength: 80 },
            },
          }),
        },
        responses: {
          '201': createdResponse('Customer created successfully', { $ref: '#/components/schemas/Customer' }),
          ...commonAuthErrors,
          '409': errorRef('CUSTOMER_EMAIL_EXISTS'),
        },
      },
    },
    '/customers/{id}': {
      get: {
        tags: ['Customers'],
        summary: 'Get customer details',
        security: tenantAuth,
        parameters: [idParam('Customer ID')],
        responses: {
          '200': okResponse('Customer retrieved successfully', { $ref: '#/components/schemas/Customer' }),
          ...commonAuthErrors,
          '404': errorRef('CUSTOMER_NOT_FOUND'),
        },
      },
      patch: {
        tags: ['Customers'],
        summary: 'Update a customer (OWNER, ADMIN)',
        security: tenantAuth,
        parameters: [idParam('Customer ID')],
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            minProperties: 1,
            properties: {
              name: { type: 'string', minLength: 1, maxLength: 160 },
              email: { type: 'string', format: 'email', maxLength: 254 },
              phone: { type: ['string', 'null'], maxLength: 30 },
              company: { type: ['string', 'null'], maxLength: 160 },
              billingAddress: { type: ['string', 'null'], maxLength: 500 },
              vatNumber: { type: ['string', 'null'], maxLength: 80 },
            },
          }),
        },
        responses: {
          '200': okResponse('Customer updated successfully', { $ref: '#/components/schemas/Customer' }),
          ...commonAuthErrors,
          '404': errorRef('CUSTOMER_NOT_FOUND'),
          '409': errorRef('CUSTOMER_EMAIL_EXISTS'),
        },
      },
    },
    '/customers/{id}/subscriptions': {
      get: {
        tags: ['Customers'],
        summary: 'List all subscriptions for a customer',
        security: tenantAuth,
        parameters: [idParam('Customer ID')],
        responses: {
          '200': okResponse('Customer subscriptions retrieved successfully', {
            type: 'array',
            items: { $ref: '#/components/schemas/Subscription' },
          }),
          ...commonAuthErrors,
          '404': errorRef('CUSTOMER_NOT_FOUND'),
        },
      },
    },

    // ─── Subscriptions ───────────────────────────────────────
    '/subscriptions': {
      get: {
        tags: ['Subscriptions'],
        summary: 'List subscriptions',
        security: tenantAuth,
        parameters: [
          ...pageParams,
          { name: 'status', in: 'query', schema: { $ref: '#/components/schemas/SubscriptionStatus' } },
          { name: 'customerId', in: 'query', schema: { type: 'string' } },
        ],
        responses: {
          '200': okResponse(
            'Subscriptions retrieved successfully',
            { type: 'array', items: { $ref: '#/components/schemas/Subscription' } },
            true,
          ),
          ...commonAuthErrors,
        },
      },
      post: {
        tags: ['Subscriptions'],
        summary: 'Create a subscription (OWNER, ADMIN)',
        security: tenantAuth,
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            required: ['customerId', 'planId'],
            properties: {
              customerId: { type: 'string' },
              planId: { type: 'string' },
              startDate: { type: 'string', format: 'date-time' },
              skipTrial: { type: 'boolean', default: false },
            },
          }),
        },
        responses: {
          '201': createdResponse('Subscription created successfully', {
            $ref: '#/components/schemas/Subscription',
          }),
          ...commonAuthErrors,
          '404': errorRef('Customer or plan not found'),
          '422': errorRef('Plan inactive'),
        },
      },
    },
    '/subscriptions/{id}': {
      get: {
        tags: ['Subscriptions'],
        summary: 'Get subscription details with events and invoices',
        security: tenantAuth,
        parameters: [idParam('Subscription ID')],
        responses: {
          '200': okResponse('Subscription retrieved successfully', { $ref: '#/components/schemas/Subscription' }),
          ...commonAuthErrors,
          '404': errorRef('SUBSCRIPTION_NOT_FOUND'),
        },
      },
    },
    '/subscriptions/{id}/cancel': {
      post: {
        tags: ['Subscriptions'],
        summary: 'Cancel a subscription now or at period end (OWNER, ADMIN)',
        security: tenantAuth,
        parameters: [idParam('Subscription ID')],
        requestBody: {
          required: false,
          content: jsonContent({
            type: 'object',
            properties: {
              immediately: { type: 'boolean', default: false },
              reason: { type: 'string', maxLength: 500 },
            },
          }),
        },
        responses: {
          '200': okResponse('Subscription canceled successfully', { $ref: '#/components/schemas/Subscription' }),
          ...commonAuthErrors,
          '404': errorRef('SUBSCRIPTION_NOT_FOUND'),
        },
      },
    },
    '/subscriptions/{id}/pause': {
      post: {
        tags: ['Subscriptions'],
        summary: 'Pause a subscription (OWNER, ADMIN)',
        security: tenantAuth,
        parameters: [idParam('Subscription ID')],
        responses: {
          '200': okResponse('Subscription paused successfully', { $ref: '#/components/schemas/Subscription' }),
          ...commonAuthErrors,
          '404': errorRef('SUBSCRIPTION_NOT_FOUND'),
        },
      },
    },
    '/subscriptions/{id}/resume': {
      post: {
        tags: ['Subscriptions'],
        summary: 'Resume a paused subscription (OWNER, ADMIN)',
        security: tenantAuth,
        parameters: [idParam('Subscription ID')],
        responses: {
          '200': okResponse('Subscription resumed successfully', { $ref: '#/components/schemas/Subscription' }),
          ...commonAuthErrors,
          '404': errorRef('SUBSCRIPTION_NOT_FOUND'),
        },
      },
    },
    '/subscriptions/{id}/change-plan': {
      post: {
        tags: ['Subscriptions'],
        summary: 'Schedule a plan switch for the next billing period (OWNER, ADMIN)',
        security: tenantAuth,
        parameters: [idParam('Subscription ID')],
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            required: ['planId'],
            additionalProperties: false,
            properties: { planId: { type: 'string', minLength: 1 } },
          }),
        },
        responses: {
          '200': okResponse('Subscription plan change scheduled successfully', {
            $ref: '#/components/schemas/Subscription',
          }),
          ...commonAuthErrors,
          '404': errorRef('SUBSCRIPTION_NOT_FOUND or PLAN_NOT_FOUND'),
          '409': errorRef('SUBSCRIPTION_ALREADY_ENDED, INVALID_SUBSCRIPTION_STATE, or SAME_PLAN'),
        },
      },
    },

    // ─── Invoices ────────────────────────────────────────────
    '/invoices': {
      get: {
        tags: ['Invoices'],
        summary: 'List invoices, newest first',
        security: tenantAuth,
        parameters: [
          ...pageParams,
          { name: 'status', in: 'query', schema: { $ref: '#/components/schemas/InvoiceStatus' } },
          { name: 'customerId', in: 'query', schema: { type: 'string' } },
          { name: 'subscriptionId', in: 'query', schema: { type: 'string' } },
          {
            name: 'search',
            in: 'query',
            description: 'Matches the invoice number, customer name or email',
            schema: { type: 'string', minLength: 1, maxLength: 100 },
          },
          {
            name: 'from',
            in: 'query',
            description: 'YYYY-MM-DD, on issuedAt, in the merchant timezone, inclusive',
            schema: { type: 'string', format: 'date' },
          },
          {
            name: 'to',
            in: 'query',
            description: 'YYYY-MM-DD, on issuedAt, in the merchant timezone, inclusive',
            schema: { type: 'string', format: 'date' },
          },
        ],
        responses: {
          '200': okResponse(
            'Invoices retrieved successfully',
            { type: 'array', items: { $ref: '#/components/schemas/Invoice' } },
            true,
          ),
          ...commonAuthErrors,
        },
      },
    },
    '/invoices/{id}': {
      get: {
        tags: ['Invoices'],
        summary: 'Get an invoice with its line items',
        security: tenantAuth,
        parameters: [idParam('Invoice ID')],
        responses: {
          '200': okResponse('Invoice retrieved successfully', { $ref: '#/components/schemas/Invoice' }),
          ...commonAuthErrors,
          '404': errorRef('INVOICE_NOT_FOUND'),
        },
      },
    },
    '/invoices/{id}/pdf': {
      get: {
        tags: ['Invoices'],
        summary: 'Download the invoice PDF',
        description:
          'Returns the stored PDF from Vercel Blob, or renders it, stores it and returns it. A VOID invoice gets its own copy stamped VOID.',
        security: tenantAuth,
        parameters: [idParam('Invoice ID')],
        responses: {
          '200': {
            description: 'The PDF file, as an attachment named after the invoice number',
            content: { 'application/pdf': { schema: { type: 'string', format: 'binary' } } },
          },
          ...commonAuthErrors,
          '404': errorRef('INVOICE_NOT_FOUND'),
          '409': errorRef('INVOICE_NOT_ISSUED (a DRAFT invoice)'),
        },
      },
    },
    '/invoices/{id}/send': {
      post: {
        tags: ['Invoices'],
        summary: 'Email the invoice, with its PDF attached, to the customer (OWNER, ADMIN)',
        security: tenantAuth,
        parameters: [idParam('Invoice ID')],
        responses: {
          '200': okResponse('Invoice sent successfully', {
            type: 'object',
            properties: { sentTo: { type: 'string', format: 'email' } },
          }),
          ...commonAuthErrors,
          '404': errorRef('INVOICE_NOT_FOUND'),
          '409': errorRef('INVOICE_NOT_SENDABLE (DRAFT or VOID)'),
          '502': errorRef('EMAIL_FAILED'),
        },
      },
    },
    '/invoices/{id}/void': {
      post: {
        tags: ['Invoices'],
        summary: 'Void an unpaid OPEN or OVERDUE invoice (OWNER, ADMIN)',
        security: tenantAuth,
        parameters: [idParam('Invoice ID')],
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            required: ['reason'],
            additionalProperties: false,
            properties: { reason: { type: 'string', minLength: 3, maxLength: 500 } },
          }),
        },
        responses: {
          '200': okResponse('Invoice voided successfully', { $ref: '#/components/schemas/Invoice' }),
          ...commonAuthErrors,
          '404': errorRef('INVOICE_NOT_FOUND'),
          '409': errorRef('INVOICE_NOT_VOIDABLE'),
        },
      },
    },

    // ─── Analytics ───────────────────────────────────────────
    '/analytics/summary': {
      get: {
        tags: ['Analytics'],
        summary: 'Dashboard revenue and subscription summary (OWNER, ADMIN)',
        security: tenantAuth,
        parameters: [
          { name: 'currency', in: 'query', schema: { type: 'string', pattern: '^[A-Za-z]{3}$' } },
        ],
        responses: {
          '200': okResponse('Analytics summary retrieved successfully', { type: 'object' }),
          ...commonAuthErrors,
        },
      },
    },
    '/analytics/mrr': {
      get: {
        tags: ['Analytics'],
        summary: 'Monthly recurring revenue trend (OWNER, ADMIN)',
        security: tenantAuth,
        parameters: [
          { name: 'currency', in: 'query', schema: { type: 'string', pattern: '^[A-Za-z]{3}$' } },
          { name: 'months', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 24, default: 12 } },
        ],
        responses: {
          '200': okResponse('MRR trend retrieved successfully', { type: 'object' }),
          ...commonAuthErrors,
        },
      },
    },
    '/analytics/churn': {
      get: {
        tags: ['Analytics'],
        summary: 'Cancellations and churn rate by month (OWNER, ADMIN)',
        security: tenantAuth,
        parameters: [
          { name: 'currency', in: 'query', schema: { type: 'string', pattern: '^[A-Za-z]{3}$' } },
          { name: 'months', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 24, default: 12 } },
        ],
        responses: {
          '200': okResponse('Churn metrics retrieved successfully', { type: 'object' }),
          ...commonAuthErrors,
        },
      },
    },
    '/analytics/renewals': {
      get: {
        tags: ['Analytics'],
        summary: 'Upcoming renewals within the next N days (OWNER, ADMIN)',
        security: tenantAuth,
        parameters: [
          { name: 'days', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 90, default: 30 } },
          ...pageParams,
        ],
        responses: {
          '200': okResponse('Upcoming renewals retrieved successfully', { type: 'array', items: { type: 'object' } }, true),
          ...commonAuthErrors,
        },
      },
    },

    // ─── Onboarding & Invitations ────────────────────────────
    '/merchants': {
      post: {
        tags: ['Merchant'],
        summary: 'Create a new merchant and become its first OWNER (onboarding)',
        security: bearerOnly,
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            required: ['name'],
            additionalProperties: false,
            properties: {
              name: { type: 'string', minLength: 1, maxLength: 200 },
              email: { type: ['string', 'null'], format: 'email' },
              phone: { type: ['string', 'null'], maxLength: 30 },
              address: { type: ['string', 'null'], maxLength: 500 },
              logoUrl: { type: ['string', 'null'], format: 'uri' },
              vatNumber: { type: ['string', 'null'], maxLength: 80 },
              defaultCurrency: { type: 'string', pattern: '^[A-Za-z]{3}$', default: 'BDT' },
              timezone: { type: 'string', default: 'Asia/Dhaka' },
              vatRate: { oneOf: [{ type: 'number' }, { type: 'string' }], default: 0 },
              invoicePrefix: { type: 'string', minLength: 1, maxLength: 20 },
              invoiceDueDays: { type: 'integer', minimum: 0, maximum: 365, default: 7 },
            },
          }),
        },
        responses: {
          '201': createdResponse('Merchant created successfully', { $ref: '#/components/schemas/Merchant' }),
          '400': errorRef('Validation error'),
          '401': errorRef('Missing, invalid, or expired access token'),
        },
      },
    },
    '/invitations/{token}': {
      get: {
        tags: ['Members'],
        summary: 'Preview a team invitation by token (Public)',
        parameters: [
          {
            name: 'token',
            in: 'path',
            required: true,
            schema: { type: 'string', minLength: 16, maxLength: 256 },
          },
        ],
        responses: {
          '200': okResponse('Invitation retrieved successfully', { type: 'object' }),
          '400': errorRef('Malformed token'),
          '404': errorRef('INVITATION_NOT_FOUND'),
        },
      },
    },
    '/invitations/accept': {
      post: {
        tags: ['Members'],
        summary: 'Accept an email invitation and join the merchant team',
        security: bearerOnly,
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            required: ['token'],
            additionalProperties: false,
            properties: { token: { type: 'string', minLength: 16, maxLength: 256 } },
          }),
        },
        responses: {
          '200': okResponse('Invitation accepted successfully', { type: 'object' }),
          '401': errorRef('Not logged in'),
          '403': errorRef('INVITATION_EMAIL_MISMATCH'),
          '404': errorRef('INVITATION_NOT_FOUND'),
          '409': errorRef('INVITATION_NOT_PENDING or MEMBER_ALREADY_EXISTS'),
          '410': errorRef('INVITATION_EXPIRED'),
        },
      },
    },

    // ─── Payments & Public Pay ───────────────────────────────
    '/payments': {
      get: {
        tags: ['Payments'],
        summary: 'List payments with filters (OWNER, ADMIN)',
        security: tenantAuth,
        parameters: [
          ...pageParams,
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['PENDING', 'SUCCEEDED', 'FAILED', 'REFUNDED'] } },
          { name: 'gateway', in: 'query', schema: { type: 'string', enum: ['MANUAL', 'SSLCOMMERZ', 'STRIPE'] } },
          {
            name: 'method',
            in: 'query',
            schema: { type: 'string', enum: ['CARD', 'BKASH', 'NAGAD', 'BANK_TRANSFER', 'CASH', 'CHEQUE'] },
          },
          { name: 'invoiceId', in: 'query', schema: { type: 'string' } },
          { name: 'search', in: 'query', schema: { type: 'string', maxLength: 100 } },
          { name: 'from', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'to', in: 'query', schema: { type: 'string', format: 'date' } },
        ],
        responses: {
          '200': okResponse('Payments retrieved successfully', { type: 'array', items: { type: 'object' } }, true),
          ...commonAuthErrors,
        },
      },
    },
    '/invoices/{id}/pay-link': {
      post: {
        tags: ['Payments'],
        summary: 'Create or reuse a Stripe Checkout session for an invoice (OWNER, ADMIN)',
        security: tenantAuth,
        parameters: [
          idParam('Invoice ID'),
          { name: 'Idempotency-Key', in: 'header', required: false, schema: { type: 'string', minLength: 1, maxLength: 255 } },
        ],
        responses: {
          '200': okResponse('Payment link created', { type: 'object' }),
          ...commonAuthErrors,
          '404': errorRef('INVOICE_NOT_FOUND'),
          '409': errorRef('INVOICE_NOT_PAYABLE, IDEMPOTENCY_KEY_CONFLICT, or PAYMENT_ALREADY_COMPLETED'),
        },
      },
    },
    '/invoices/{id}/payments': {
      post: {
        tags: ['Payments'],
        summary: 'Record an offline/manual payment (cash, bKash, Nagad, cheque, bank transfer) (OWNER, ADMIN)',
        security: tenantAuth,
        parameters: [
          idParam('Invoice ID'),
          { name: 'Idempotency-Key', in: 'header', required: false, schema: { type: 'string', minLength: 1, maxLength: 255 } },
        ],
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            required: ['amount', 'method'],
            additionalProperties: false,
            properties: {
              amount: { oneOf: [{ type: 'number' }, { type: 'string' }], example: '2875.00' },
              method: { type: 'string', enum: ['CARD', 'BKASH', 'NAGAD', 'BANK_TRANSFER', 'CASH', 'CHEQUE'] },
              reference: { type: ['string', 'null'], maxLength: 255 },
              note: { type: ['string', 'null'], maxLength: 1000 },
              paidAt: { type: 'string', example: '2026-12-27' },
            },
          }),
        },
        responses: {
          '201': createdResponse('Payment recorded successfully', { type: 'object' }),
          '200': okResponse('Payment already recorded (idempotent replay)', { type: 'object' }),
          ...commonAuthErrors,
          '404': errorRef('INVOICE_NOT_FOUND'),
          '409': errorRef('INVOICE_NOT_PAYABLE or IDEMPOTENCY_KEY_CONFLICT'),
          '422': errorRef('INVALID_AMOUNT or OVERPAYMENT'),
        },
      },
    },
    '/pay/verify-session': {
      post: {
        tags: ['Public Pay'],
        summary: 'Verify and settle a completed Stripe Checkout session and return invoice receipt',
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            required: ['sessionId'],
            additionalProperties: false,
            properties: { sessionId: { type: 'string', example: 'cs_test_a1b2c3' } },
          }),
        },
        responses: {
          '200': okResponse('Payment session verified', { type: 'object' }),
          '404': errorRef('SESSION_NOT_FOUND or PAY_LINK_NOT_FOUND'),
        },
      },
    },
    '/pay/{payToken}': {
      get: {
        tags: ['Public Pay'],
        summary: 'Public invoice summary for customer payment page',
        parameters: [{ name: 'payToken', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': okResponse('Invoice retrieved', { type: 'object' }),
          '404': errorRef('PAY_LINK_NOT_FOUND'),
        },
      },
    },
    '/pay/{payToken}/pdf': {
      get: {
        tags: ['Public Pay'],
        summary: 'Download invoice A4 PDF using public payToken',
        parameters: [{ name: 'payToken', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': {
            description: 'The PDF file attachment',
            content: { 'application/pdf': { schema: { type: 'string', format: 'binary' } } },
          },
          '404': errorRef('PAY_LINK_NOT_FOUND'),
        },
      },
    },
    '/pay/{payToken}/checkout': {
      post: {
        tags: ['Public Pay'],
        summary: 'Start Stripe Checkout session from public pay page',
        parameters: [{ name: 'payToken', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': okResponse('Checkout started', { type: 'object' }),
          '404': errorRef('PAY_LINK_NOT_FOUND'),
          '409': errorRef('NOTHING_TO_PAY'),
        },
      },
    },
    '/webhooks/stripe': {
      post: {
        tags: ['Webhooks'],
        summary: 'Receive and verify Stripe webhook events',
        responses: {
          '200': okResponse('Webhook received', { type: 'object' }),
          '400': errorRef('INVALID_WEBHOOK_SIGNATURE'),
        },
      },
    },

    // ─── Simulation & Activity ───────────────────────────────
    '/simulation/clock': {
      get: {
        tags: ['Simulation'],
        summary: 'Read the sandbox simulation clock (OWNER, ADMIN)',
        security: tenantAuth,
        responses: {
          '200': okResponse('Simulation clock retrieved successfully', { type: 'object' }),
          ...commonAuthErrors,
          '422': errorRef('SIMULATION_DISABLED'),
        },
      },
      post: {
        tags: ['Simulation'],
        summary: 'Advance the sandbox clock by N days and run billing immediately (OWNER, ADMIN)',
        security: tenantAuth,
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            required: ['advanceDays'],
            additionalProperties: false,
            properties: { advanceDays: { type: 'integer', minimum: 1, maximum: 365 } },
          }),
        },
        responses: {
          '200': okResponse('Simulation clock advanced and billing executed', { type: 'object' }),
          ...commonAuthErrors,
          '422': errorRef('SIMULATION_DISABLED'),
        },
      },
      delete: {
        tags: ['Simulation'],
        summary: 'Reset the sandbox simulation clock back to real time (OWNER, ADMIN)',
        security: tenantAuth,
        responses: {
          '200': okResponse('Simulation clock reset to real time', { type: 'object' }),
          ...commonAuthErrors,
          '422': errorRef('SIMULATION_DISABLED'),
        },
      },
    },
    '/simulation/run-billing': {
      post: {
        tags: ['Simulation'],
        summary: 'Execute the billing and overdue job immediately for this sandbox merchant (OWNER, ADMIN)',
        security: tenantAuth,
        responses: {
          '200': okResponse('Billing run completed successfully', { type: 'object' }),
          ...commonAuthErrors,
          '422': errorRef('SIMULATION_DISABLED'),
        },
      },
    },
    '/activity': {
      get: {
        tags: ['Activity'],
        summary: 'List tenant audit trail entries, newest first (OWNER, ADMIN)',
        security: tenantAuth,
        parameters: [
          ...pageParams,
          { name: 'actorUserId', in: 'query', schema: { type: 'string' } },
          { name: 'entityType', in: 'query', schema: { type: 'string' } },
          { name: 'action', in: 'query', schema: { type: 'string' } },
          { name: 'from', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'to', in: 'query', schema: { type: 'string', format: 'date' } },
        ],
        responses: {
          '200': okResponse('Activity log retrieved successfully', { type: 'array', items: { type: 'object' } }, true),
          ...commonAuthErrors,
        },
      },
    },

    '/notifications': {
      get: {
        tags: ['Notifications'],
        summary: 'Live dashboard alerts for the bell menu (OWNER, ADMIN)',
        security: tenantAuth,
        responses: {
          '200': okResponse('Notifications retrieved successfully', { type: 'array', items: { type: 'object' } }),
          ...commonAuthErrors,
        },
      },
    },

    // ─── Ledgerly AI (Read-only GET Assistant) ───────────────
    '/ai/chat': {
      post: {
        tags: ['Ledgerly AI'],
        summary: 'Ask Ledgerly AI a read-only question (EN / Bangla / Banglish)',
        security: tenantAuth,
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            required: ['message'],
            additionalProperties: false,
            properties: {
              message: { type: 'string', minLength: 1, maxLength: 2000 },
              history: {
                type: 'array',
                maxItems: 12,
                items: {
                  type: 'object',
                  required: ['role', 'content'],
                  properties: {
                    role: { type: 'string', enum: ['user', 'model'] },
                    content: { type: 'string' },
                  },
                },
              },
            },
          }),
        },
        responses: {
          '200': okResponse('AI response generated successfully', { type: 'object' }),
          ...commonAuthErrors,
          '503': errorRef('AI_NOT_CONFIGURED (missing GEMINI_API_KEY)'),
        },
      },
    },
    '/ai/transcribe': {
      post: {
        tags: ['Ledgerly AI'],
        summary: 'Convert recorded speech (EN / Bangla / Banglish) to text',
        security: tenantAuth,
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            required: ['audioBase64', 'mimeType'],
            additionalProperties: false,
            properties: {
              audioBase64: { type: 'string' },
              mimeType: { type: 'string', example: 'audio/webm' },
            },
          }),
        },
        responses: {
          '200': okResponse('Audio transcribed successfully', {
            type: 'object',
            properties: { text: { type: 'string' } },
          }),
          ...commonAuthErrors,
          '503': errorRef('AI_NOT_CONFIGURED (missing GEMINI_API_KEY)'),
        },
      },
    },
  },
} as const
