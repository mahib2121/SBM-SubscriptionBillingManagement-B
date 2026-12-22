import { NextFunction, Request, Response } from 'express';
import httpStatus from "http-status";
import { ZodError } from 'zod';
import { Prisma } from '../../generated/prisma/client';
import config from '../config';
import { AppError } from '../errors/AppError';

export const globalErrorHandler = (
    err: any,
    _req: Request,
    res: Response,
    _next: NextFunction,
) => {
    const isDevelopment = config.node_env === 'development';

    if (isDevelopment) {
        console.log('Error from Global Error Handler', err)
    }

    let statusCode: number = httpStatus.INTERNAL_SERVER_ERROR;
    let errorMessage: string = err?.message || "Internal Server Error";
    let errorDetails: unknown = undefined;
    let errorCode: string | undefined = undefined;

    if (err instanceof AppError) {
        statusCode = err.statusCode;
        errorCode = err.code;
    } else if (err instanceof ZodError) {
        statusCode = httpStatus.BAD_REQUEST;
        errorMessage = "Validation failed";
        errorDetails = err.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
        }));
    } else if (err?.type === "entity.parse.failed") {
        statusCode = httpStatus.BAD_REQUEST;
        errorMessage = "Malformed JSON in request body";
    } else if (err instanceof Prisma.PrismaClientValidationError) {
        statusCode = httpStatus.BAD_REQUEST;
        errorMessage = "You have provided incorrect field type or missing fields"
    } else if (err instanceof Prisma.PrismaClientKnownRequestError) {
        if (err.code === "P2002") {
            statusCode = httpStatus.CONFLICT;
            errorMessage = "Duplicate Key Error"
        } else if (err.code === "P2003") {
            statusCode = httpStatus.BAD_REQUEST;
            errorMessage = "Foreign key constraint failed"
        } else if (err.code === "P2025") {
            statusCode = httpStatus.NOT_FOUND;
            errorMessage = "An operation failed because it depends on one or more records that were required but not found."
        }
    } else if (err instanceof Prisma.PrismaClientInitializationError) {
        statusCode = httpStatus.SERVICE_UNAVAILABLE;
        errorMessage = "Can't reach database server"
    } else if (err instanceof Prisma.PrismaClientUnknownRequestError) {
        errorMessage = "Error occurred during query execution"
    }

    // Never leak internal error details for unexpected 5xx errors outside development.
    const isServerError = statusCode >= 500;

    res.status(statusCode).json({
        success: false,
        statusCode,
        code: errorCode,
        message: isServerError && !isDevelopment ? "Internal Server Error" : errorMessage,
        errors: errorDetails,
        stack: isDevelopment ? err?.stack : undefined,
    })
}
