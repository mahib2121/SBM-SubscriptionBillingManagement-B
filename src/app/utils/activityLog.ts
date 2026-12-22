import { Prisma } from '../../generated/prisma/client'

export interface IActivityLogInput {
    merchantId: string
    actorUserId?: string | null // null when the worker or a webhook made the change
    action: string // e.g. subscription.cancel, invoice.void
    entityType: string
    entityId: string
    before?: unknown
    after?: unknown
}

/** Keys that must never reach the audit trail, at any depth. */
const SECRET_KEYS = new Set([
    'password',
    'passwordHash',
    'token',
    'tokenHash',
    'refreshToken',
    'accessToken',
    'encryptedSecret',
    'secret',
])

/**
 * Turns a snapshot into plain JSON: secret keys are dropped, Decimals become strings
 * (through their toJSON) and Dates become ISO strings.
 */
const toJson = (value: unknown): Prisma.InputJsonValue | undefined => {
    if (value === undefined || value === null) return undefined
    return JSON.parse(JSON.stringify(value, (key, v) => (SECRET_KEYS.has(key) ? undefined : v)))
}

/** Writes one ActivityLog row. Call it with the same `tx` as the change it records. */
export const logActivity = (tx: Prisma.TransactionClient, input: IActivityLogInput) =>
    tx.activityLog.create({
        data: {
            merchantId: input.merchantId,
            actorUserId: input.actorUserId ?? null,
            action: input.action,
            entityType: input.entityType,
            entityId: input.entityId,
            before: toJson(input.before),
            after: toJson(input.after),
        },
    })
