import { Request, Response } from 'express'
import httpStatus from 'http-status'
import { catchAsync } from '../../utils/catchAsync'
import { sendResponse } from '../../utils/sendResponse'
import { MemberService } from './member.service'

const getId = (req: Request): string => req.params.id as string

const list = catchAsync(async (req: Request, res: Response) => {
  const result = await MemberService.list(req.tenant!.merchantId, req.query)

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Members retrieved successfully',
    data: result.data,
    meta: result.meta,
  })
})

const invite = catchAsync(async (req: Request, res: Response) => {
  const result = await MemberService.invite(
    req.tenant!.merchantId,
    req.user!.userId,
    req.body,
  )

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: 'Invitation sent successfully',
    data: result,
  })
})

const updateRole = catchAsync(async (req: Request, res: Response) => {
  const result = await MemberService.updateRole(
    req.tenant!.merchantId,
    req.user!.userId,
    getId(req),
    req.body,
  )

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Member role updated successfully',
    data: result,
  })
})

const remove = catchAsync(async (req: Request, res: Response) => {
  const result = await MemberService.remove(
    req.tenant!.merchantId,
    req.user!.userId,
    getId(req),
  )

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Member removed successfully',
    data: result,
  })
})

const getInvitation = catchAsync(async (req: Request, res: Response) => {
  const result = await MemberService.getInvitationByToken(String(req.params.token))

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Invitation retrieved successfully',
    data: result,
  })
})

const acceptInvitation = catchAsync(async (req: Request, res: Response) => {
  const result = await MemberService.acceptInvitation(
    { userId: req.user!.userId, email: req.user!.email },
    req.body.token,
  )

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Invitation accepted successfully',
    data: result,
  })
})

export const MemberController = {
  list,
  invite,
  updateRole,
  remove,
  getInvitation,
  acceptInvitation,
}
