import { Prisma } from '../../generated/prisma/client'
import { prisma } from '../lib/prisma'

/**
 * "Now" for billing code. Returns the merchant's simulated time if it is a sandbox merchant
 * with a SystemClock row, otherwise the real time. Pass `tx` inside a transaction.
 * Billing code must use this instead of `new Date()`.
 */
export const getNow = async (merchantId: string, tx: Prisma.TransactionClient = prisma): Promise<Date> => {
    const merchant = await tx.merchant.findUnique({
        where: { id: merchantId },
        select: { isSandbox: true, systemClock: { select: { simulatedNow: true } } },
    })

    if (merchant?.isSandbox && merchant.systemClock) {
        return merchant.systemClock.simulatedNow
    }

    return new Date()
}
