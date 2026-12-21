import dotenv from "dotenv";
import path from "path";

dotenv.config({ path: path.join(process.cwd(), ".env") });

const required = (name: string): string => {
    const value = process.env[name]?.trim();
    if (!value) {
        throw new Error(`Missing required environment variable: ${name}`);
    }
    return value;
};

export default {
    node_env: process.env.NODE_ENV,
    port: process.env.PORT || 5000,
    frontend_url: process.env.FRONTEND_URL,
    jwt_access_secret: required("JWT_ACCESS_SECRET"),
    jwt_access_expires_in: process.env.JWT_ACCESS_EXPIRES_IN || "15m",
    // Refresh tokens are opaque random strings (hashed in the refresh_tokens table), not JWTs.
    jwt_refresh_expires_in: process.env.JWT_REFRESH_EXPIRES_IN || "7d",
}
