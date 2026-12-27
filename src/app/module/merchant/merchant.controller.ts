import { Request, Response } from 'express'
import httpStatus from 'http-status'
import { catchAsync } from '../../utils/catchAsync'
import { sendResponse } from '../../utils/sendResponse'
import { MerchantService } from './merchant.service'

const get = catchAsync(async (req: Request, res: Response) => {
  const result = await MerchantService.get(req.tenant!.merchantId)

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Merchant retrieved successfully',
    data: result,
  })
})

const update = catchAsync(async (req: Request, res: Response) => {
  const result = await MerchantService.update(
    req.tenant!.merchantId,
    req.user!.userId,
    req.body,
  )

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Merchant updated successfully',
    data: result,
  })
})

const create = catchAsync(async (req: Request, res: Response) => {
  const result = await MerchantService.create(req.user!.userId, req.body)

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: 'Merchant created successfully',
    data: result,
  })
})

export const MerchantController = {
  create,
  get,
  update,
}
