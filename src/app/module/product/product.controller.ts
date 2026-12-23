import { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { ProductService } from "./product.service";

// validateRequest has already checked params.id is a string.
const getId = (req: Request): string => req.params.id as string;

const create = catchAsync(async (req: Request, res: Response) => {
  const result = await ProductService.create(
    req.tenant!.merchantId,
    req.user!.userId,
    req.body,
  );

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Product created successfully",
    data: result,
  });
});

const list = catchAsync(async (req: Request, res: Response) => {
  const result = await ProductService.list(req.tenant!.merchantId, req.query);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Products retrieved successfully",
    data: result.data,
    meta: result.meta,
  });
});

const get = catchAsync(async (req: Request, res: Response) => {
  const result = await ProductService.get(req.tenant!.merchantId, getId(req));

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Product retrieved successfully",
    data: result,
  });
});

const update = catchAsync(async (req: Request, res: Response) => {
  const result = await ProductService.update(
    req.tenant!.merchantId,
    req.user!.userId,
    getId(req),
    req.body,
  );

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Product updated successfully",
    data: result,
  });
});

const archive = catchAsync(async (req: Request, res: Response) => {
  const result = await ProductService.archive(
    req.tenant!.merchantId,
    req.user!.userId,
    getId(req),
  );

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Product archived successfully",
    data: result,
  });
});

export const ProductController = {
  create,
  list,
  get,
  update,
  archive,
};
