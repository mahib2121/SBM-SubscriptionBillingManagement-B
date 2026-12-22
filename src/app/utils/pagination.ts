export const DEFAULT_PAGE = 1
export const DEFAULT_LIMIT = 20
export const MAX_LIMIT = 100

export interface IPaginationOptions {
    page?: number | string
    limit?: number | string
}

export interface IPagination {
    page: number
    limit: number
    skip: number
    take: number
}

const toPositiveInt = (value: number | string | undefined, fallback: number) => {
    const n = Number(value)
    return Number.isInteger(n) && n > 0 ? n : fallback
}

/** page defaults to 1; limit defaults to 20 and is capped at 100. Pass skip and take to Prisma. */
const getPagination = (options: IPaginationOptions = {}): IPagination => {
    const page = toPositiveInt(options.page, DEFAULT_PAGE)
    const limit = Math.min(toPositiveInt(options.limit, DEFAULT_LIMIT), MAX_LIMIT)
    return { page, limit, skip: (page - 1) * limit, take: limit }
}

/** The `meta` object for sendResponse. */
const getMeta = (pagination: Pick<IPagination, 'page' | 'limit'>, total: number) => ({
    page: pagination.page,
    limit: pagination.limit,
    total,
    totalPages: Math.ceil(total / pagination.limit),
})

export const paginationHelper = {
    getPagination,
    getMeta,
}
