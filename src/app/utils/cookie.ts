import { CookieOptions, Response } from "express";
import config from "../config";

const isProduction = config.node_env === "production";

// Cross-site cookies (frontend and backend on different domains, e.g. on Vercel)
// need sameSite "none", which browsers only accept together with secure: true.
const baseOptions: CookieOptions = {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? "none" : "lax",
};

const ONE_DAY = 1000 * 60 * 60 * 24;

export const setAuthCookies = (res: Response, accessToken: string, refreshToken: string) => {
    res.cookie("accessToken", accessToken, { ...baseOptions, maxAge: ONE_DAY });
    res.cookie("refreshToken", refreshToken, { ...baseOptions, maxAge: ONE_DAY * 7 });
};
