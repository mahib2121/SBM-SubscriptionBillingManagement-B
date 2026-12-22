/**
 * An error that carries the HTTP status code to send back to the client, and optionally
 * a machine-readable code such as "PLAN_INACTIVE" that the frontend can branch on.
 */
export class AppError extends Error {
    public readonly statusCode: number;
    public readonly code?: string;

    constructor(statusCode: number, message: string, code?: string) {
        super(message);
        this.name = "AppError";
        this.statusCode = statusCode;
        this.code = code;
        Error.captureStackTrace?.(this, this.constructor);
    }
}
