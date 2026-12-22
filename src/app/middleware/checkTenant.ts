import { NextFunction, Request, Response } from "express";
import httpStatus from "http-status";
import { MerchantRole } from "../../generated/prisma/enums";
import { AppError } from "../errors/AppError";
import { prisma } from "../lib/prisma";
import { catchAsync } from "../utils/catchAsync";

/** The merchant this request acts on, and the caller's role inside it. */
export interface IRequestTenant {
    merchantId: string;
    role: MerchantRole;
}

declare global {
    namespace Express {
        interface Request {
            tenant?: IRequestTenant
        }
    }
}

export const MERCHANT_HEADER = "x-merchant-id";

/**
 * Resolves the merchant from the X-Merchant-Id header and checks the logged-in user's Membership.
 * Must run after auth(). Puts { merchantId, role } on req.tenant.
 *   400 MERCHANT_ID_REQUIRED   header missing
 *   403 MERCHANT_ACCESS_DENIED no membership, or the merchant is inactive or deleted
 *                              (same answer for all three, so merchant ids cannot be probed)
 */
export const checkTenant = catchAsync(async (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
        throw new AppError(httpStatus.UNAUTHORIZED, "You are not logged in. Please log in to access this resource.");
    }

    const merchantId = req.get(MERCHANT_HEADER)?.trim();
    if (!merchantId) {
        throw new AppError(httpStatus.BAD_REQUEST, "The X-Merchant-Id header is required", "MERCHANT_ID_REQUIRED");
    }

    const membership = await prisma.membership.findUnique({
        where: { userId_merchantId: { userId: req.user.userId, merchantId } },
        select: { role: true, merchant: { select: { isActive: true, deletedAt: true } } },
    });

    if (!membership || !membership.merchant.isActive || membership.merchant.deletedAt) {
        throw new AppError(httpStatus.FORBIDDEN, "You don't have access to this merchant", "MERCHANT_ACCESS_DENIED");
    }

    req.tenant = { merchantId, role: membership.role };
    next();
});
