import { Request, Response } from 'express'
import httpStatus from 'http-status'
import { catchAsync } from '../../utils/catchAsync'
import { sendResponse } from '../../utils/sendResponse'
import type { IActivityListQuery } from './activity.interface'
import { ActivityService } from './activity.service'

const list = catchAsync(async (req: Request, res: Response) => {
  const result = await ActivityService.list(
    req.tenant!.merchantId,
    req.query as unknown as IActivityListQuery,
  )

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Activity log retrieved successfully',
    data: result.data,
    meta: result.meta,
  })
})

export const ActivityController = {
  list,
}
