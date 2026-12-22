import { Prisma } from '../../generated/prisma/client'
import { prisma } from './prisma'

/**
 * Models scoped by a required merchantId. WebhookEvent is left out on purpose: its merchantId
 * is null until a callback is matched, so it is always queried through the base client.
 */
export const TENANT_MODELS: ReadonlySet<Prisma.ModelName> = new Set<Prisma.ModelName>([
    'Membership',
    'Invitation',
    'Product',
    'Plan',
    'Customer',
    'Subscription',
    'SubscriptionEvent',
    'Invoice',
    'InvoiceLineItem',
    'Payment',
    'PaymentGatewayConfig',
    'Notification',
    'ActivityLog',
    'SystemClock',
])

const WHERE_OPERATIONS = new Set([
    'findUnique',
    'findUniqueOrThrow',
    'findFirst',
    'findFirstOrThrow',
    'findMany',
    'count',
    'aggregate',
    'groupBy',
    'update',
    'updateMany',
    'updateManyAndReturn',
    'delete',
    'deleteMany',
    'upsert',
])

const CREATE_OPERATIONS = new Set(['create', 'createMany', 'createManyAndReturn'])

class TenantScopeError extends Error {
    constructor(model: string, operation: string) {
        super(`Tenant scope violation: ${model}.${operation} referenced another merchant`)
        this.name = 'TenantScopeError'
    }
}

type TArgs = Record<string, any>

const scopeWhere = (where: TArgs | undefined, merchantId: string, model: string, operation: string) => {
    if (where?.merchantId !== undefined && where.merchantId !== merchantId) {
        throw new TenantScopeError(model, operation)
    }
    return { ...where, merchantId }
}

/** Sets merchantId on create data. Data that connects the merchant relation itself is left alone. */
const scopeCreateData = (data: TArgs, merchantId: string, model: string, operation: string) => {
    if (data.merchant !== undefined) return data
    if (data.merchantId !== undefined && data.merchantId !== merchantId) {
        throw new TenantScopeError(model, operation)
    }
    return { ...data, merchantId }
}

/** Update data may not move a row to another merchant. */
const checkUpdateData = (data: TArgs | undefined, merchantId: string, model: string, operation: string) => {
    if (data?.merchantId !== undefined && data.merchantId !== merchantId) {
        throw new TenantScopeError(model, operation)
    }
}

/**
 * A Prisma client that adds `merchantId` to every read and write on tenant tables.
 *
 * This is a safety net. Services still pass merchantId themselves. It does NOT cover
 * raw SQL ($queryRaw / $executeRaw) or nested writes and nested reads (include / connect),
 * so those must filter by hand.
 */
export const tenantPrisma = (merchantId: string) =>
    prisma.$extends({
        name: 'tenant-scope',
        query: {
            $allModels: {
                async $allOperations({ model, operation, args, query }) {
                    if (!TENANT_MODELS.has(model as Prisma.ModelName)) {
                        return query(args)
                    }

                    const scoped: TArgs = { ...(args as TArgs) }

                    if (WHERE_OPERATIONS.has(operation)) {
                        scoped.where = scopeWhere(scoped.where, merchantId, model, operation)
                    }

                    if (CREATE_OPERATIONS.has(operation)) {
                        scoped.data = Array.isArray(scoped.data)
                            ? scoped.data.map((d: TArgs) => scopeCreateData(d, merchantId, model, operation))
                            : scopeCreateData(scoped.data, merchantId, model, operation)
                    }

                    if (operation === 'upsert') {
                        scoped.create = scopeCreateData(scoped.create, merchantId, model, operation)
                        checkUpdateData(scoped.update, merchantId, model, operation)
                    }

                    if (operation === 'update' || operation === 'updateMany' || operation === 'updateManyAndReturn') {
                        checkUpdateData(scoped.data, merchantId, model, operation)
                    }

                    return query(scoped as typeof args)
                },
            },
        },
    })

export type TTenantPrisma = ReturnType<typeof tenantPrisma>
