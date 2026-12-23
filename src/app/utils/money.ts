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

/** T with every Decimal, at any depth, replaced by its formatted string. */
export type TMoneyFormatted<T> = T extends Prisma.Decimal
    ? string
    : T extends Date
      ? T
      : T extends Array<infer U>
        ? TMoneyFormatted<U>[]
        : T extends object
          ? { [K in keyof T]: TMoneyFormatted<T[K]> }
          : T

/**
 * Formats every Decimal in a record (nested relations and arrays included) as "2500.00",
 * for API responses. Dates and other values are left as they are.
 */
const formatDeep = <T>(value: T): TMoneyFormatted<T> => {
    if (Prisma.Decimal.isDecimal(value)) return format(value) as TMoneyFormatted<T>
    if (Array.isArray(value)) return value.map(formatDeep) as TMoneyFormatted<T>
    if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
        const result: Record<string, unknown> = {}
        for (const [key, v] of Object.entries(value)) result[key] = formatDeep(v)
        return result as TMoneyFormatted<T>
    }
    return value as TMoneyFormatted<T>
}

export const money = {
    round,
    format,
    formatDeep,
}
