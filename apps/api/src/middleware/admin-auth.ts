import type { RequestHandler } from "express";
import { UnauthorizedError } from "../errors";
import { verifySession, type AdminConfig } from "../lib/session";

/**
 * Dashboard auth: `Authorization: Bearer <session token>` from `POST /api/auth/login`.
 * The dashboard keeps the token in its own httpOnly cookie and forwards it server-side.
 */
export function adminAuth(cfg: AdminConfig): RequestHandler {
  return (req, res, next) => {
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) throw new UnauthorizedError("Missing session token");
    const email = verifySession(header.slice(7).trim(), cfg);
    if (!email) throw new UnauthorizedError("Invalid or expired session");
    res.locals.adminEmail = email;
    next();
  };
}
