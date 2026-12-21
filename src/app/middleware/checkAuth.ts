import { NextFunction, Request, Response } from "express";
import httpStatus from "http-status";
import { PlatformRole } from "../../generated/prisma/enums";
import config from "../config";
import { AppError } from "../errors/AppError";
import { prisma } from "../lib/prisma";
import { IRequestUser } from "../module/auth/auth.interface";
import { catchAsync } from "../utils/catchAsync";
import { jwtUtils } from "../utils/jwt";

declare global {
    namespace Express {
        interface Request {
            user?: IRequestUser
        }
    }
}

const getAccessToken = (req: Request): string | undefined => {
    if (req.cookies?.accessToken) return req.cookies.accessToken;
    const header = req.headers.authorization;
    if (!header) return undefined;
    return header.startsWith("Bearer ") ? header.slice(7) : header;
};

/**
 * Requires a valid access token. With roles given, also requires one of those platform roles:
 *   auth()                            -> any logged-in user
 *   auth(PlatformRole.PLATFORM_ADMIN) -> platform admins only
 * Merchant-level roles (OWNER / ADMIN) live on Membership and are checked per merchant.
 */
export const auth = (...requiredRoles: PlatformRole[]) => {
    return catchAsync(async (req: Request, _res: Response, next: NextFunction) => {
        const token = getAccessToken(req);

        if (!token) {
            throw new AppError(httpStatus.UNAUTHORIZED, "You are not logged in. Please log in to access this resource.");
        }

        const verified = jwtUtils.verifyToken(token, config.jwt_access_secret);

        if (!verified.success) {
            throw new AppError(httpStatus.UNAUTHORIZED, "Invalid or expired access token");
        }

        // Load the user so role changes, deactivation and deletion take effect immediately.
        const user = await prisma.user.findUnique({
            where: { id: verified.data.userId },
            select: { id: true, email: true, name: true, platformRole: true, isActive: true, deletedAt: true },
        });

        if (!user || user.deletedAt) {
            throw new AppError(httpStatus.UNAUTHORIZED, "User not found. Please log in again.");
        }

        if (!user.isActive) {
            throw new AppError(httpStatus.FORBIDDEN, "Your account has been deactivated. Please contact support.");
        }

        if (requiredRoles.length && !requiredRoles.includes(user.platformRole)) {
            throw new AppError(httpStatus.FORBIDDEN, "You don't have permission to access this resource.");
        }

        req.user = {
            userId: user.id,
            email: user.email,
            name: user.name,
            platformRole: user.platformRole,
        };

        next();
    });
};
