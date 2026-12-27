import { Request, Response } from 'express'
import httpStatus from 'http-status'
import { AppError } from '../../errors/AppError'
import { catchAsync } from '../../utils/catchAsync'
import { clearAuthCookies, setAuthCookies } from '../../utils/cookie'
import { sendResponse } from '../../utils/sendResponse'
import { IClientInfo } from './auth.interface'
import { AuthService } from './auth.service'
import config from '../../config'

const getClientInfo = (req: Request): IClientInfo => ({
    userAgent: req.get('user-agent'),
    ipAddress: req.ip,
})

/** Browsers send the refresh token as a cookie; other clients may send it in the body. */
const getRefreshToken = (req: Request): string | undefined =>
    req.cookies?.refreshToken || req.body?.refreshToken

const register = catchAsync(async (req: Request, res: Response) => {
    const { user, accessToken, refreshToken } = await AuthService.register(req.body, getClientInfo(req))

    setAuthCookies(res, accessToken, refreshToken)

    sendResponse(res, {
        statusCode: httpStatus.CREATED,
        success: true,
        message: 'User registered successfully',
        data: { user, accessToken, refreshToken },
    })
})

const login = catchAsync(async (req: Request, res: Response) => {
    const { user, accessToken, refreshToken } = await AuthService.login(req.body, getClientInfo(req))

    setAuthCookies(res, accessToken, refreshToken)

    sendResponse(res, {
        statusCode: httpStatus.OK,
        success: true,
        message: 'User logged in successfully',
        data: { user, accessToken, refreshToken },
    })
})

const googleLogin = catchAsync(async (req: Request, res: Response) => {
    const payload = req.body;

    const { user, accessToken, refreshToken } = await AuthService.googleLogin(payload, getClientInfo(req));

    setAuthCookies(res, accessToken, refreshToken)

    sendResponse(res, {
        statusCode: httpStatus.OK,
        success: true,
        message: "New tokens generated successfully",
        data: { user, accessToken, refreshToken },
    });
});

const getMe = catchAsync(async (req: Request, res: Response) => {
    if (!req.user) {
        throw new AppError(httpStatus.UNAUTHORIZED, 'You are not logged in')
    }

    const result = await AuthService.getMe(req.user)

    sendResponse(res, {
        statusCode: httpStatus.OK,
        success: true,
        message: 'User profile fetched successfully',
        data: result,
    })
})

const refreshToken = catchAsync(async (req: Request, res: Response) => {
    const token = getRefreshToken(req)
    if (!token) {
        throw new AppError(httpStatus.UNAUTHORIZED, 'Refresh token is missing')
    }

    const result = await AuthService.refreshToken(token, getClientInfo(req))

    setAuthCookies(res, result.accessToken, result.refreshToken)

    sendResponse(res, {
        statusCode: httpStatus.OK,
        success: true,
        message: 'New tokens generated successfully',
        data: result,
    })
})

const logout = catchAsync(async (req: Request, res: Response) => {
    await AuthService.logout(getRefreshToken(req))

    clearAuthCookies(res)

    sendResponse(res, {
        statusCode: httpStatus.OK,
        success: true,
        message: 'User logged out successfully',
        data: null,
    })
})

export const AuthController = {
    register,
    login,
    googleLogin,
    getMe,
    refreshToken,
    logout,
}
