import { Prisma } from '../../generated/prisma/client'

export type TMoneyInput = Prisma.Decimal | string | number

/**
 * Rounds to 2 decimals, half up (2.005 -> 2.01, -2.005 -> -2.01).
 * Numbers are converted through their string form, so pass strings or Decimals for exact values.
 */
const round = (value: TMoneyInput): Prisma.Decimal =>
    new Prisma.Decimal(value).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)

/** Rounded and formatted with exactly 2 decimals, e.g. "2500.00", for API responses. */
const format = (value: TMoneyInput): string => round(value).toFixed(2)

export const money = {
    round,
    format,
}
