import { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { PlanService } from "./plan.service";

// validateRequest has already checked params.id is a string.
const getId = (req: Request): string => req.params.id as string;

const create = catchAsync(async (req: Request, res: Response) => {
  const result = await PlanService.create(
    req.tenant!.merchantId,
    req.user!.userId,
    req.body,
  );

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Plan created successfully",
    data: result,
  });
});

const list = catchAsync(async (req: Request, res: Response) => {
  const result = await PlanService.list(req.tenant!.merchantId, req.query);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Plans retrieved successfully",
    data: result.data,
    meta: result.meta,
  });
});

const get = catchAsync(async (req: Request, res: Response) => {
  const result = await PlanService.get(req.tenant!.merchantId, getId(req));

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Plan retrieved successfully",
    data: result,
  });
});

const update = catchAsync(async (req: Request, res: Response) => {
  const result = await PlanService.update(
    req.tenant!.merchantId,
    req.user!.userId,
    getId(req),
    req.body,
  );

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Plan updated successfully",
    data: result,
  });
});

const archive = catchAsync(async (req: Request, res: Response) => {
  const result = await PlanService.archive(
    req.tenant!.merchantId,
    req.user!.userId,
    getId(req),
  );

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Plan archived successfully",
    data: result,
  });
});

export const PlanController = {
  create,
  list,
  get,
  update,
  archive,
};
