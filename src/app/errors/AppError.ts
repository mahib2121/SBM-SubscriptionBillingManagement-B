/** An error that carries the HTTP status code to send back to the client. */
export class AppError extends Error {
    public readonly statusCode: number;

    constructor(statusCode: number, message: string) {
        super(message);
        this.name = "AppError";
        this.statusCode = statusCode;
        Error.captureStackTrace?.(this, this.constructor);
    }
}
