import { Request, Response } from 'express'
import httpStatus from 'http-status'
import { catchAsync } from '../../utils/catchAsync'
import { sendResponse } from '../../utils/sendResponse'
import { SubscriptionService } from './subscription.service'

// validateRequest has already checked params.id is a string.
const getId = (req: Request): string => req.params.id as string

const create = catchAsync(async (req: Request, res: Response) => {
    const result = await SubscriptionService.create(req.tenant!.merchantId, req.user!.userId, req.body)

    sendResponse(res, {
        statusCode: httpStatus.CREATED,
        success: true,
        message: 'Subscription created successfully',
        data: result,
    })
})

const list = catchAsync(async (req: Request, res: Response) => {
    const result = await SubscriptionService.list(req.tenant!.merchantId, req.query)

    sendResponse(res, {
        statusCode: httpStatus.OK,
        success: true,
        message: 'Subscriptions retrieved successfully',
        data: result.data,
        meta: result.meta,
    })
})

const get = catchAsync(async (req: Request, res: Response) => {
    const result = await SubscriptionService.get(req.tenant!.merchantId, getId(req))

    sendResponse(res, {
        statusCode: httpStatus.OK,
        success: true,
        message: 'Subscription retrieved successfully',
        data: result,
    })
})

const cancel = catchAsync(async (req: Request, res: Response) => {
    const result = await SubscriptionService.cancel(req.tenant!.merchantId, req.user!.userId, getId(req), req.body)

    sendResponse(res, {
        statusCode: httpStatus.OK,
        success: true,
        message: 'Subscription cancellation processed',
        data: result,
    })
})

const pause = catchAsync(async (req: Request, res: Response) => {
    const result = await SubscriptionService.pause(req.tenant!.merchantId, req.user!.userId, getId(req))

    sendResponse(res, {
        statusCode: httpStatus.OK,
        success: true,
        message: 'Subscription paused successfully',
        data: result,
    })
})

const resume = catchAsync(async (req: Request, res: Response) => {
    const result = await SubscriptionService.resume(req.tenant!.merchantId, req.user!.userId, getId(req))

    sendResponse(res, {
        statusCode: httpStatus.OK,
        success: true,
        message: 'Subscription resumed successfully',
        data: result,
    })
})

const changePlan = catchAsync(async (req: Request, res: Response) => {
    const result = await SubscriptionService.changePlan(req.tenant!.merchantId, req.user!.userId, getId(req), req.body)

    sendResponse(res, {
        statusCode: httpStatus.OK,
        success: true,
        message: 'Subscription plan change scheduled successfully',
        data: result,
    })
})

export const SubscriptionController = {
    create,
    list,
    get,
    cancel,
    pause,
    resume,
    changePlan,
}
