import { Router } from "express";
import { loginRequestSchema, type LoginResponse, type MeResponse } from "@mini-langfuse/shared";
import { HttpError, UnauthorizedError } from "../errors";
import { FailureLimiter } from "../lib/rate-limit";
import { checkAdminCredentials, issueSession, type AdminConfig } from "../lib/session";
import { adminAuth } from "../middleware/admin-auth";
import { validate, validated } from "../middleware/validate";

export function authRouter(cfg: AdminConfig, limiter = new FailureLimiter()) {
  const router = Router();

  router.post("/login", validate(loginRequestSchema), (req, res) => {
    const client = req.ip ?? "unknown";
    if (limiter.isBlocked(client)) {
      throw new HttpError(429, "Too many failed logins, try again later", "too_many_requests");
    }
    const { email, password } = validated(res, loginRequestSchema);
    if (!checkAdminCredentials(email, password, cfg)) {
      limiter.fail(client);
      throw new UnauthorizedError("Wrong email or password");
    }
    limiter.reset(client);
    const body: LoginResponse = issueSession(cfg);
    res.json(body);
  });

  router.get("/me", adminAuth(cfg), (_req, res) => {
    const body: MeResponse = { email: res.locals.adminEmail as string };
    res.json(body);
  });

  return router;
}
