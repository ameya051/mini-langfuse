import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { HttpError } from "../errors";

type BodyParserError = Error & { type?: string; status?: number };

/** The one place errors become responses. Routes just throw (Express 5 forwards async errors). */
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (res.headersSent) return;

  if (err instanceof ZodError) {
    res.status(400).json({
      error: "validation_error",
      message: "Request validation failed",
      issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
    return;
  }

  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.code, message: err.message });
    return;
  }

  const bodyErr = err as BodyParserError;
  if (bodyErr.type === "entity.too.large") {
    res.status(413).json({ error: "payload_too_large", message: "Request body is too large" });
    return;
  }
  if (bodyErr.type === "entity.parse.failed") {
    res.status(400).json({ error: "invalid_json", message: "Request body is not valid JSON" });
    return;
  }

  req.log?.error({ err }, "unhandled error");
  res
    .status(500)
    .json({ error: "internal_error", message: "Internal server error", requestId: req.id });
};
