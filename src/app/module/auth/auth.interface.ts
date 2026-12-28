import { PlatformRole } from "../../../generated/prisma/enums"

/** What the access token carries and what checkAuth puts on req.user. */
export interface IRequestUser {
    userId: string
    email: string
    name: string
    platformRole: PlatformRole
}

/** Request metadata stored alongside each refresh token. */
export interface IClientInfo {
    userAgent?: string
    ipAddress?: string
}

export interface IGoogleLoginPayload {
	idToken: string;
}