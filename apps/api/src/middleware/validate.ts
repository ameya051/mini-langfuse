import type { RequestHandler, Response } from "express";
import type { z } from "zod";

type Source = "body" | "query";

/**
 * Parses `req[source]` with a Zod schema and stores the result on `res.locals`.
 * A ZodError is thrown on failure; the error middleware turns it into a 400.
 */
export function validate(schema: z.ZodType, source: Source = "body"): RequestHandler {
  return (req, res, next) => {
    res.locals[source] = schema.parse(req[source]);
    next();
  };
}

/** Typed read of what `validate(schema, source)` stored. */
export function validated<S extends z.ZodType>(
  res: Response,
  _schema: S,
  source: Source = "body",
): z.infer<S> {
  return res.locals[source] as z.infer<S>;
}
