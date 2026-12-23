import { Request, Response } from 'express'
import httpStatus from 'http-status'
import { catchAsync } from '../../utils/catchAsync'
import { sendResponse } from '../../utils/sendResponse'
import { CustomerService } from './customer.service'

export const CustomerController = {
  create: catchAsync(async (req: Request, res: Response) => sendResponse(res, { success: true, statusCode: httpStatus.CREATED, message: 'Customer created successfully', data: await CustomerService.create(req.tenant!.merchantId, req.body) })),
  list: catchAsync(async (req: Request, res: Response) => {
    const result = await CustomerService.list(req.tenant!.merchantId, req.query as any)
    sendResponse(res, { success: true, statusCode: httpStatus.OK, message: 'Customers retrieved successfully', data: result.data, meta: result.meta })
  }),
  get: catchAsync(async (req: Request, res: Response) => sendResponse(res, { success: true, statusCode: httpStatus.OK, message: 'Customer retrieved successfully', data: await CustomerService.get(req.tenant!.merchantId, req.params.id) })),
  update: catchAsync(async (req: Request, res: Response) => sendResponse(res, { success: true, statusCode: httpStatus.OK, message: 'Customer updated successfully', data: await CustomerService.update(req.tenant!.merchantId, req.params.id, req.body) })),
  subscriptions: catchAsync(async (req: Request, res: Response) => sendResponse(res, { success: true, statusCode: httpStatus.OK, message: 'Customer subscriptions retrieved successfully', data: await CustomerService.subscriptions(req.tenant!.merchantId, req.params.id) })),
}
