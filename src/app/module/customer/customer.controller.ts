import { Request, Response } from 'express'
import httpStatus from 'http-status'
import { catchAsync } from '../../utils/catchAsync'
import { sendResponse } from '../../utils/sendResponse'
import { CustomerService } from './customer.service'

// validateRequest has already checked params.id is a string.
const getId = (req: Request): string => req.params.id as string

const create = catchAsync(async (req: Request, res: Response) => {
    const result = await CustomerService.create(req.tenant!.merchantId, req.user!.userId, req.body)

    sendResponse(res, {
        statusCode: httpStatus.CREATED,
        success: true,
        message: 'Customer created successfully',
        data: result,
    })
})

const list = catchAsync(async (req: Request, res: Response) => {
    const result = await CustomerService.list(req.tenant!.merchantId, req.query)

    sendResponse(res, {
        statusCode: httpStatus.OK,
        success: true,
        message: 'Customers retrieved successfully',
        data: result.data,
        meta: result.meta,
    })
})

const get = catchAsync(async (req: Request, res: Response) => {
    const result = await CustomerService.get(req.tenant!.merchantId, getId(req))

    sendResponse(res, {
        statusCode: httpStatus.OK,
        success: true,
        message: 'Customer retrieved successfully',
        data: result,
    })
})

const update = catchAsync(async (req: Request, res: Response) => {
    const result = await CustomerService.update(req.tenant!.merchantId, req.user!.userId, getId(req), req.body)

    sendResponse(res, {
        statusCode: httpStatus.OK,
        success: true,
        message: 'Customer updated successfully',
        data: result,
    })
})

const subscriptions = catchAsync(async (req: Request, res: Response) => {
    const result = await CustomerService.subscriptions(req.tenant!.merchantId, getId(req))

    sendResponse(res, {
        statusCode: httpStatus.OK,
        success: true,
        message: 'Customer subscriptions retrieved successfully',
        data: result,
    })
})

export const CustomerController = {
    create,
    list,
    get,
    update,
    subscriptions,
}
