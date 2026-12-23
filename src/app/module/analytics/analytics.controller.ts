import { Request, Response } from 'express'
import httpStatus from 'http-status'
import { catchAsync } from '../../utils/catchAsync'
import { sendResponse } from '../../utils/sendResponse'
import { TRenewalsQuery, TSummaryQuery, TTrendQuery } from './analytics.interface'
import { AnalyticsService } from './analytics.service'

// validateRequest has already parsed the query, so its defaults are filled in.
const summary = catchAsync(async (req: Request, res: Response) => {
    const result = await AnalyticsService.summary(req.tenant!.merchantId, req.query as TSummaryQuery)

    sendResponse(res, {
        statusCode: httpStatus.OK,
        success: true,
        message: 'Summary retrieved successfully',
        data: result,
    })
})

const mrr = catchAsync(async (req: Request, res: Response) => {
    const result = await AnalyticsService.mrr(req.tenant!.merchantId, req.query as unknown as TTrendQuery)

    sendResponse(res, {
        statusCode: httpStatus.OK,
        success: true,
        message: 'MRR retrieved successfully',
        data: result,
    })
})

const churn = catchAsync(async (req: Request, res: Response) => {
    const result = await AnalyticsService.churn(req.tenant!.merchantId, req.query as unknown as TTrendQuery)

    sendResponse(res, {
        statusCode: httpStatus.OK,
        success: true,
        message: 'Churn retrieved successfully',
        data: result,
    })
})

const renewals = catchAsync(async (req: Request, res: Response) => {
    const result = await AnalyticsService.renewals(req.tenant!.merchantId, req.query as unknown as TRenewalsQuery)

    sendResponse(res, {
        statusCode: httpStatus.OK,
        success: true,
        message: 'Upcoming renewals retrieved successfully',
        data: result.data,
        meta: result.meta,
    })
})

export const AnalyticsController = {
    summary,
    mrr,
    churn,
    renewals,
}
