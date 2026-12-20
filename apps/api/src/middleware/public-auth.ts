import type { RequestHandler, Response } from "express";
import { eq } from "drizzle-orm";
import { projects, type Db } from "@mini-langfuse/shared/db";
import { UnauthorizedError } from "../errors";
import { verifySecret } from "../lib/keys";

type CachedProject = { id: string; secretKeyHash: string; expires: number };

/**
 * HTTP Basic auth for SDK endpoints: username = public key, password = secret key.
 * Sets `res.locals.projectId`. Project rows are cached briefly; the secret is still
 * checked on every request.
 */
export function publicAuth(db: Db, ttlMs = 60_000): RequestHandler {
  const cache = new Map<string, CachedProject>();

  return async (req, res, next) => {
    const header = req.headers.authorization;
    if (!header?.startsWith("Basic ")) throw new UnauthorizedError();

    const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
    const sep = decoded.indexOf(":");
    if (sep <= 0) throw new UnauthorizedError();
    const publicKey = decoded.slice(0, sep);
    const secretKey = decoded.slice(sep + 1);

    let project = cache.get(publicKey);
    if (!project || project.expires < Date.now()) {
      const [row] = await db
        .select({ id: projects.id, secretKeyHash: projects.secretKeyHash })
        .from(projects)
        .where(eq(projects.publicKey, publicKey))
        .limit(1);
      if (!row) {
        cache.delete(publicKey);
        throw new UnauthorizedError();
      }
      project = { ...row, expires: Date.now() + ttlMs };
      cache.set(publicKey, project);
    }

    if (!verifySecret(secretKey, project.secretKeyHash)) throw new UnauthorizedError();
    res.locals.projectId = project.id;
    next();
  };
}

export function projectIdOf(res: Response): string {
  const id = res.locals.projectId;
  if (typeof id !== "string") throw new UnauthorizedError();
  return id;
}
