import { NextFunction, Request, Response } from "express";
import { ZodType } from "zod";

/** Schemas for the parts of a request. Each one that is given is validated and replaced by its parsed value. */
export type TRequestSchemas = {
    body?: ZodType;
    params?: ZodType;
    query?: ZodType;
};

const isZodSchema = (value: unknown): value is ZodType =>
    typeof value === "object" && value !== null && "safeParse" in value;

/**
 * Validates a request against zod schemas and replaces each part with its parsed value.
 *   validateRequest(bodySchema)                       -> body only (how auth uses it)
 *   validateRequest({ params, query, body })          -> any combination of parts
 */
export const validateRequest = (schema: ZodType | TRequestSchemas) => {
    const schemas: TRequestSchemas = isZodSchema(schema) ? { body: schema } : schema;

    return (req: Request, _res: Response, next: NextFunction) => {
        if (schemas.params) {
            const result = schemas.params.safeParse(req.params ?? {});
            if (!result.success) return next(result.error);
            req.params = result.data as Request["params"];
        }

        if (schemas.query) {
            const result = schemas.query.safeParse(req.query ?? {});
            if (!result.success) return next(result.error);
            // Express 5 exposes req.query through a getter, so it cannot be assigned directly.
            Object.defineProperty(req, "query", {
                value: result.data,
                writable: true,
                configurable: true,
                enumerable: true,
            });
        }

        if (schemas.body) {
            const result = schemas.body.safeParse(req.body ?? {});
            if (!result.success) return next(result.error);
            req.body = result.data;
        }

        next();
    };
};
