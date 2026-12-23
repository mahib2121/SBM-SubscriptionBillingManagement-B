import { Request, Response } from 'express'
import httpStatus from 'http-status'
import { catchAsync } from '../../utils/catchAsync'
import { sendResponse } from '../../utils/sendResponse'
import { SubscriptionService } from './subscription.service'

export const SubscriptionController = {
  create: catchAsync(async (req: Request, res: Response) => sendResponse(res, { success: true, statusCode: httpStatus.CREATED, message: 'Subscription created successfully', data: await SubscriptionService.create(req.tenant!.merchantId, req.user!.userId, req.body) })),
  list: catchAsync(async (req: Request, res: Response) => { const result = await SubscriptionService.list(req.tenant!.merchantId, req.query as any); sendResponse(res, { success: true, statusCode: httpStatus.OK, message: 'Subscriptions retrieved successfully', data: result.data, meta: result.meta }) }),
  get: catchAsync(async (req: Request, res: Response) => sendResponse(res, { success: true, statusCode: httpStatus.OK, message: 'Subscription retrieved successfully', data: await SubscriptionService.get(req.tenant!.merchantId, req.params.id) })),
  cancel: catchAsync(async (req: Request, res: Response) => sendResponse(res, { success: true, statusCode: httpStatus.OK, message: 'Subscription cancellation processed', data: await SubscriptionService.cancel(req.tenant!.merchantId, req.user!.userId, req.params.id, req.body) })),
  pause: catchAsync(async (req: Request, res: Response) => sendResponse(res, { success: true, statusCode: httpStatus.OK, message: 'Subscription paused successfully', data: await SubscriptionService.pause(req.tenant!.merchantId, req.user!.userId, req.params.id) })),
  resume: catchAsync(async (req: Request, res: Response) => sendResponse(res, { success: true, statusCode: httpStatus.OK, message: 'Subscription resumed successfully', data: await SubscriptionService.resume(req.tenant!.merchantId, req.user!.userId, req.params.id) })),
}
