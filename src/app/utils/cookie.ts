import { CookieOptions, Response } from "express";
import config from "../config";
import { durationToMs } from "./duration";

const isProduction = config.node_env === "production";

// Cross-site cookies (frontend and backend on different domains, e.g. on Vercel)
// need sameSite "none", which browsers only accept together with secure: true.
const baseOptions: CookieOptions = {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? "none" : "lax",
};

export const setAuthCookies = (res: Response, accessToken: string, refreshToken: string) => {
    res.cookie("accessToken", accessToken, {
        ...baseOptions,
        maxAge: durationToMs(config.jwt_access_expires_in),
    });
    res.cookie("refreshToken", refreshToken, {
        ...baseOptions,
        maxAge: durationToMs(config.jwt_refresh_expires_in),
    });
};

export const clearAuthCookies = (res: Response) => {
    res.clearCookie("accessToken", baseOptions);
    res.clearCookie("refreshToken", baseOptions);
};
