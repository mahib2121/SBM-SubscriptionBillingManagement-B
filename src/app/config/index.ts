import dotenv from "dotenv";
import path from "path";

dotenv.config({ path: path.join(process.cwd(), ".env") });

const required = (name: string, env: NodeJS.ProcessEnv = process.env): string => {
    const value = env[name]?.trim();
    if (!value) {
        throw new Error(`Missing required environment variable: ${name}`);
    }
    return value;
};

export interface StripeConfig {
    enabled: boolean;
    secretKey?: string;
    webhookSecret?: string;
    successUrl?: string;
    cancelUrl?: string;
}

const STRIPE_KEYS = [
    "STRIPE_MODE",
    "STRIPE_SECRET_KEY",
    "STRIPE_WEBHOOK_SECRET",
    "STRIPE_SUCCESS_URL",
    "STRIPE_CANCEL_URL",
] as const;

const validateUrl = (name: string, value: string, allowPlaceholder: boolean, isProduction: boolean): string => {
    const candidate = allowPlaceholder ? value.replaceAll("{CHECKOUT_SESSION_ID}", "session_test") : value;
    let url: URL;
    try {
        url = new URL(candidate);
    } catch {
        throw new Error(`${name} must be an absolute URL`);
    }
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (url.protocol !== "https:" && !(url.protocol === "http:" && local && !isProduction)) {
        throw new Error(`${name} must use HTTPS (HTTP is only allowed for localhost in development)`);
    }
    return value;
};

/** Parses and validates Stripe Test Mode configuration without logging any values. */
export const parseStripeConfig = (env: NodeJS.ProcessEnv = process.env): StripeConfig => {
    const present = STRIPE_KEYS.filter((key) => env[key]?.trim());
    if (present.length === 0) return { enabled: false };
    if (present.length !== STRIPE_KEYS.length) {
        const missing = STRIPE_KEYS.filter((key) => !env[key]?.trim());
        throw new Error(`Incomplete Stripe configuration. Missing: ${missing.join(", ")}`);
    }

    const mode = required("STRIPE_MODE", env);
    if (mode !== "test") {
        throw new Error("STRIPE_MODE must be test. Live Stripe mode is not supported.");
    }

    const secretKey = required("STRIPE_SECRET_KEY", env);
    if (!/^(sk|rk)_test_/.test(secretKey) || /_live_/.test(secretKey)) {
        throw new Error("STRIPE_SECRET_KEY must be a Stripe test-mode key");
    }

    const webhookSecret = required("STRIPE_WEBHOOK_SECRET", env);
    if (!webhookSecret.startsWith("whsec_")) {
        throw new Error("STRIPE_WEBHOOK_SECRET must be a Stripe webhook signing secret");
    }

    const isProduction = env.NODE_ENV === "production";
    const successUrl = validateUrl("STRIPE_SUCCESS_URL", required("STRIPE_SUCCESS_URL", env), true, isProduction);
    const cancelUrl = validateUrl("STRIPE_CANCEL_URL", required("STRIPE_CANCEL_URL", env), false, isProduction);

    return { enabled: true, secretKey, webhookSecret, successUrl, cancelUrl };
};

const stripe = parseStripeConfig();

export default {
    node_env: process.env.NODE_ENV,
    port: process.env.PORT || 5000,
    frontend_url: process.env.FRONTEND_URL,
    jwt_access_secret: required("JWT_ACCESS_SECRET"),
    jwt_access_expires_in: process.env.JWT_ACCESS_EXPIRES_IN || "15m",
    // Refresh tokens are opaque random strings (hashed in the refresh_tokens table), not JWTs.
    jwt_refresh_expires_in: process.env.JWT_REFRESH_EXPIRES_IN || "7d",
    // Email. Without SMTP_HOST, mail is not sent; the mailer logs it instead.
    smtp: {
        host: process.env.SMTP_HOST?.trim() || undefined,
        port: Number(process.env.SMTP_PORT || 587),
        secure: process.env.SMTP_SECURE === "true", // true for port 465
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
        from: process.env.SMTP_FROM || "Billing <no-reply@localhost>",
    },
    stripe,
    // Public page where a customer pays one invoice; the link is `${pay_page_url}/${invoice.payToken}`.
    // Without it, invoice emails go out with no pay link.
    pay_page_url: process.env.PAY_PAGE_URL?.trim().replace(/\/+$/, "") || undefined,
    // Vercel Blob (private store) for invoice PDFs. On Vercel the SDK signs in with OIDC
    // (BLOB_STORE_ID + VERCEL_OIDC_TOKEN, added when the store is connected to the project);
    // elsewhere it uses BLOB_READ_WRITE_TOKEN. Without either, PDFs are rendered on every
    // download and not stored.
    blob: {
        enabled: Boolean(process.env.BLOB_READ_WRITE_TOKEN?.trim() || process.env.BLOB_STORE_ID?.trim()),
    },
    // Gemini API (free tier) for Ledgerly AI read-only assistant & Speech-to-Text.
    gemini: {
        apiKey: process.env.GEMINI_API_KEY?.trim() || undefined,
        models: [
            "gemini-2.5-flash-lite",
            "gemini-flash-lite-latest",
            "gemini-2.5-flash",
            "gemini-flash-latest",
        ] as const,
    },
    google_client_id: process.env.GOOGLE_CLIENT_ID,
};
