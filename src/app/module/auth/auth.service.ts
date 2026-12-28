import bcrypt from 'bcryptjs'
import crypto from 'crypto'
import httpStatus from 'http-status'
import config from '../../config'
import { AppError } from '../../errors/AppError'
import { AuthProvider, PlatformRole, Prisma } from '../../../generated/prisma/client'
import { prisma } from '../../lib/prisma'
import { durationToMs } from '../../utils/duration'
import { jwtUtils } from '../../utils/jwt'
import { IClientInfo, IGoogleLoginPayload, IRequestUser } from './auth.interface'
import { TLoginPayload, TRegisterPayload } from './auth.validation'
import { TokenPayload } from 'google-auth-library'
import { googleClient } from '../../lib/googleAuth'

const BCRYPT_ROUNDS = 10

type TTokenUser = { id: string; email: string; name: string; platformRole: IRequestUser['platformRole'] }

const hashToken = (token: string) => crypto.createHash('sha256').update(token).digest('hex')

const createAccessToken = (user: TTokenUser) => {
    const payload: IRequestUser = {
        userId: user.id,
        email: user.email,
        name: user.name,
        platformRole: user.platformRole,
    }
    return jwtUtils.createToken(payload, config.jwt_access_secret, config.jwt_access_expires_in)
}

/**
 * Refresh tokens are opaque random strings. Only their SHA-256 hash is stored,
 * so a database leak does not expose usable tokens.
 */
const createRefreshToken = async (
    userId: string,
    client: IClientInfo,
    db: Prisma.TransactionClient = prisma,
) => {
    const token = crypto.randomBytes(48).toString('base64url')
    const record = await db.refreshToken.create({
        data: {
            userId,
            tokenHash: hashToken(token),
            userAgent: client.userAgent?.slice(0, 255),
            ipAddress: client.ipAddress,
            expiresAt: new Date(Date.now() + durationToMs(config.jwt_refresh_expires_in)),
        },
    })
    return { token, id: record.id }
}

const issueTokens = async (user: TTokenUser, client: IClientInfo) => {
    const accessToken = createAccessToken(user)
    const { token: refreshToken } = await createRefreshToken(user.id, client)
    return { accessToken, refreshToken }
}

const assertCanLogIn = (user: { isActive: boolean; deletedAt: Date | null }) => {
    if (user.deletedAt) {
        throw new AppError(httpStatus.FORBIDDEN, 'This account has been deleted')
    }
    if (!user.isActive) {
        throw new AppError(httpStatus.FORBIDDEN, 'This account has been deactivated. Please contact support.')
    }
}

const register = async (payload: TRegisterPayload, client: IClientInfo) => {
    const existing = await prisma.user.findUnique({ where: { email: payload.email } })
    if (existing) {
        throw new AppError(httpStatus.CONFLICT, 'A user with this email already exists')
    }

    const passwordHash = await bcrypt.hash(payload.password, BCRYPT_ROUNDS)

    // One transaction, so a failure while issuing tokens doesn't leave a half-registered user.
    return prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
            data: {
                name: payload.name,
                email: payload.email,
                phone: payload.phone,
                passwordHash,
                lastLoginAt: new Date(),
            },
            omit: { passwordHash: true },
        })

        const accessToken = createAccessToken(user)
        const { token: refreshToken } = await createRefreshToken(user.id, client, tx)
        return { user, accessToken, refreshToken }
    })
}

const login = async (payload: TLoginPayload, client: IClientInfo) => {
    const user = await prisma.user.findUnique({ where: { email: payload.email } })

    // Same message for unknown email and wrong password, so emails can't be enumerated.

    if (!user?.passwordHash && user?.authProvider === AuthProvider.GOOGLE) {
        throw new AppError(httpStatus.BAD_REQUEST, "Password is not set yet. Please login with Google and set password")
    }

    const isPasswordMatched = user ? await bcrypt.compare(payload.password, user.passwordHash as string) : false
    if (!user || !isPasswordMatched) {
        throw new AppError(httpStatus.UNAUTHORIZED, 'Invalid email or password')
    }

    assertCanLogIn(user)

    const { passwordHash: _passwordHash, ...safeUser } = await prisma.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
    })

    const tokens = await issueTokens(safeUser, client)
    return { user: safeUser, ...tokens }
}

const googleLogin = async (payload: IGoogleLoginPayload,  client: IClientInfo) => {
    let googleIdTokenPayload: TokenPayload | null | undefined = null;
    try {
        const ticket = await googleClient.verifyIdToken({
            idToken: payload.idToken,
            audience: config.google_client_id,
        });

        googleIdTokenPayload = ticket.getPayload();
    } catch (error) {
        console.log("Google ID token verification failed", error);
        throw new AppError(
            httpStatus.UNAUTHORIZED,
            "Invalid or expired Google ID token",
        );
    }

    if (!googleIdTokenPayload) {
        throw new AppError(
            httpStatus.UNAUTHORIZED,
            "Invalid or expired Google ID token",
        );
    }

    if (!googleIdTokenPayload.email) {
        throw new AppError(httpStatus.BAD_REQUEST, "Google email not found");
    }
    if (!googleIdTokenPayload.name) {
        throw new AppError(
            httpStatus.BAD_REQUEST,
            "Google email user name not found",
        );
    }

    const ifUserExistWithGoogleAuth = await prisma.user.findUnique({
        where: {
            email: googleIdTokenPayload.email,
            platformRole: PlatformRole.USER,
            googleId: googleIdTokenPayload.sub,
        },
    });

    let user = ifUserExistWithGoogleAuth;

    if (!ifUserExistWithGoogleAuth) {
        const ifUserExistWithCredentials = await prisma.user.findUnique({
            where: {
                email: googleIdTokenPayload.email,
                platformRole: PlatformRole.USER,
                authProvider: AuthProvider.CREDENTIAL,
            },
        });

        if (ifUserExistWithCredentials) {
            if (!ifUserExistWithCredentials.emailVerified) {
                throw new AppError(httpStatus.FORBIDDEN, "Email not verified");
            }

            if (ifUserExistWithCredentials.isActive !== true) {
                throw new AppError(httpStatus.FORBIDDEN, "User account is not active");
            }

            user = await prisma.user.update({
                where: {
                    id: ifUserExistWithCredentials.id,
                },

                data: {
                    googleId: googleIdTokenPayload.sub,
                    lastLoginAt: new Date()
                },
            });
        } else {
            // Google Register
            user = await prisma.user.create({
                data: {
                    name: googleIdTokenPayload.name,
                    email: googleIdTokenPayload.email,
                    platformRole: PlatformRole.USER,
                    googleId: googleIdTokenPayload.sub,
                    authProvider: AuthProvider.GOOGLE,
                    emailVerified: new Date(),
                    needPasswordChange: true
                }
            });
        }
    }

    if (!user) {
        throw new AppError(httpStatus.NOT_FOUND, "User not found");
    }

    const tokens = await issueTokens(user, client)
    return { user, ...tokens }
};

const getMe = async (requestUser: IRequestUser) => {
    const user = await prisma.user.findUnique({
        where: { id: requestUser.userId },
        omit: { passwordHash: true },
        include: {
            memberships: {
                select: {
                    id: true,
                    role: true,
                    merchant: { select: { id: true, name: true, slug: true, isActive: true } },
                },
            },
        },
    })

    if (!user) {
        throw new AppError(httpStatus.NOT_FOUND, 'User not found')
    }

    return user
}

/**
 * Rotates a refresh token: the presented token is revoked and a new one issued.
 * If an already-revoked token is presented again, it was probably stolen, so every
 * session of that user is revoked.
 */
const refreshToken = async (token: string, client: IClientInfo) => {
    const stored = await prisma.refreshToken.findUnique({
        where: { tokenHash: hashToken(token) },
        include: { user: true },
    })

    if (!stored) {
        throw new AppError(httpStatus.UNAUTHORIZED, 'Invalid refresh token')
    }

    if (stored.revokedAt) {
        await prisma.refreshToken.updateMany({
            where: { userId: stored.userId, revokedAt: null },
            data: { revokedAt: new Date() },
        })
        throw new AppError(httpStatus.UNAUTHORIZED, 'Refresh token has already been used. Please log in again.')
    }

    if (stored.expiresAt <= new Date()) {
        throw new AppError(httpStatus.UNAUTHORIZED, 'Refresh token has expired. Please log in again.')
    }

    assertCanLogIn(stored.user)

    const { token: newRefreshToken, id: newId } = await createRefreshToken(stored.userId, client)

    // Conditional update guards against two concurrent refreshes with the same token.
    const { count } = await prisma.refreshToken.updateMany({
        where: { id: stored.id, revokedAt: null },
        data: { revokedAt: new Date(), replacedBy: newId },
    })
    if (count === 0) {
        await prisma.refreshToken.delete({ where: { id: newId } })
        throw new AppError(httpStatus.UNAUTHORIZED, 'Refresh token has already been used. Please log in again.')
    }

    return {
        accessToken: createAccessToken(stored.user),
        refreshToken: newRefreshToken,
    }
}

const logout = async (token: string | undefined) => {
    if (!token) return
    await prisma.refreshToken.updateMany({
        where: { tokenHash: hashToken(token), revokedAt: null },
        data: { revokedAt: new Date() },
    })
}

export const AuthService = {
    register,
    login,
    googleLogin,
    getMe,
    refreshToken,
    logout,
}
