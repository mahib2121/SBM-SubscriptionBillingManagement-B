import { Request, Response } from 'express'
import httpStatus from 'http-status'
import { catchAsync } from '../../utils/catchAsync'
import { sendResponse } from '../../utils/sendResponse'
import { BillingService } from './billing.service'

const getClock = catchAsync(async (req: Request, res: Response) => {
  const result = await BillingService.getClock(req.tenant!.merchantId)

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Simulation clock retrieved successfully',
    data: result,
  })
})

const advanceClock = catchAsync(async (req: Request, res: Response) => {
  const result = await BillingService.advanceClock(
    req.tenant!.merchantId,
    req.user!.userId,
    req.body.advanceDays,
  )

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Simulation clock advanced and billing executed',
    data: result,
  })
})

const runBilling = catchAsync(async (req: Request, res: Response) => {
  const result = await BillingService.runSimulationBilling(
    req.tenant!.merchantId,
    req.user!.userId,
  )

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Billing run completed successfully',
    data: result,
  })
})

const resetClock = catchAsync(async (req: Request, res: Response) => {
  const result = await BillingService.resetClock(
    req.tenant!.merchantId,
    req.user!.userId,
  )

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Simulation clock reset to real time',
    data: result,
  })
})

export const BillingController = {
  getClock,
  advanceClock,
  runBilling,
  resetClock,
}
