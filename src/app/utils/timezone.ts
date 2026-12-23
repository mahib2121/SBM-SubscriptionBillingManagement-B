import { BillingInterval } from '../../generated/prisma/enums'

/** A wall-clock time in some timezone. month is 1-12. */
export interface IZonedParts {
    year: number
    month: number
    day: number
    hour: number
    minute: number
    second: number
    millisecond: number
}

const formatters = new Map<string, Intl.DateTimeFormat>()

const getFormatter = (timeZone: string): Intl.DateTimeFormat => {
    let formatter = formatters.get(timeZone)
    if (!formatter) {
        formatter = new Intl.DateTimeFormat('en-US', {
            timeZone,
            hourCycle: 'h23',
            year: 'numeric',
            month: 'numeric',
            day: 'numeric',
            hour: 'numeric',
            minute: 'numeric',
            second: 'numeric',
        })
        formatters.set(timeZone, formatter)
    }
    return formatter
}

/** The wall-clock time of a UTC instant in the given timezone. */
export const getZonedParts = (date: Date, timeZone: string): IZonedParts => {
    const parts = getFormatter(timeZone).formatToParts(date)
    const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find(part => part.type === type)?.value)
    return {
        year: get('year'),
        month: get('month'),
        day: get('day'),
        hour: get('hour'),
        minute: get('minute'),
        second: get('second'),
        millisecond: date.getUTCMilliseconds(),
    }
}

/** How far the timezone is ahead of UTC at this instant, in ms. */
const getOffsetMs = (date: Date, timeZone: string): number => {
    const p = getZonedParts(date, timeZone)
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, p.millisecond) - date.getTime()
}

/**
 * The UTC instant of a wall-clock time in the given timezone.
 * Out-of-range fields roll over (day 32 becomes the next month), like Date.UTC.
 */
export const zonedTimeToUtc = (p: IZonedParts, timeZone: string): Date => {
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, p.millisecond)
    // Two passes, so a DST change between the guess and the answer is handled.
    const firstGuess = asUtc - getOffsetMs(new Date(asUtc), timeZone)
    return new Date(asUtc - getOffsetMs(new Date(firstGuess), timeZone))
}

/** Day of the month (1-31) of the instant in the given timezone. */
export const getLocalDay = (date: Date, timeZone: string): number => getZonedParts(date, timeZone).day

const daysInMonth = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate()

/**
 * Adds a billing interval in the merchant's timezone, keeping the local time of day.
 * For months and years the day is the anchor day, capped to the month's length,
 * so a subscription anchored on the 31st bills on 28/29 Feb and on 31 Mar again.
 */
export const addBillingInterval = (
    date: Date,
    interval: BillingInterval,
    count: number,
    anchorDay: number,
    timeZone: string,
): Date => {
    const local = getZonedParts(date, timeZone)

    if (interval === 'DAY' || interval === 'WEEK') {
        const days = interval === 'WEEK' ? 7 * count : count
        return zonedTimeToUtc({ ...local, day: local.day + days }, timeZone)
    }

    const months = interval === 'YEAR' ? 12 * count : count
    const monthIndex = local.month - 1 + months
    const year = local.year + Math.floor(monthIndex / 12)
    const month = (monthIndex % 12) + 1
    const day = Math.min(anchorDay, daysInMonth(year, month))
    return zonedTimeToUtc({ ...local, year, month, day }, timeZone)
}
