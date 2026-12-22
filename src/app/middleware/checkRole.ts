import { NextFunction, Request, Response } from "express";
import httpStatus from "http-status";
import { MerchantRole } from "../../generated/prisma/enums";
import { AppError } from "../errors/AppError";

/**
 * Requires one of the given merchant roles. Must run after checkTenant.
 *   checkRole('OWNER')          -> owners only
 *   checkRole('OWNER', 'ADMIN') -> owners and admins
 */
export const checkRole = (...allowedRoles: MerchantRole[]) => {
    return (req: Request, _res: Response, next: NextFunction) => {
        if (!req.tenant || !allowedRoles.includes(req.tenant.role)) {
            return next(new AppError(httpStatus.FORBIDDEN, "Your role doesn't allow this action", "INSUFFICIENT_ROLE"));
        }
        next();
    };
};
