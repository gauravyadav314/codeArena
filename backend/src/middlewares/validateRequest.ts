import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ZodTypeAny } from 'zod';

type RequestPart = 'body' | 'query' | 'params';
type RequestSchemas = Partial<Record<RequestPart, ZodTypeAny>>;

type FieldError = { field: string; message: string };

export function validateRequest(schemas: RequestSchemas): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const errors: FieldError[] = [];

    for (const [part, schema] of Object.entries(schemas) as [RequestPart, ZodTypeAny][]) {
      const input = part === 'body'
        ? req.body ?? {}
        : part === 'query'
          ? req.query
          : req.params;
      const result = schema.safeParse(input);

      if (!result.success) {
        for (const issue of result.error.issues) {
          const path = issue.path.map(String).join('.');
          errors.push({
            field: path ? `${part}.${path}` : part,
            message: issue.message,
          });
        }
        continue;
      }

      if (part === 'body') req.body = result.data;
      else if (part === 'query') res.locals.validatedQuery = result.data;
      else req.params = result.data as typeof req.params;
    }

    if (errors.length > 0) {
      res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors,
      });
      return;
    }

    next();
  };
}
