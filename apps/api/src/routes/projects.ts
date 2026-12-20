import { Router } from "express";
import { z } from "zod";
import { createProjectRequestSchema } from "@mini-langfuse/shared";
import type { Db } from "@mini-langfuse/shared/db";
import { NotFoundError } from "../errors";
import type { ProjectKeyCache } from "../middleware/public-auth";
import { validate, validated } from "../middleware/validate";
import { createProject, listProjects, rotateProjectKeys } from "../services/projects";

/** Project management for the dashboard. Mounted behind `adminAuth`. */
export function projectsRouter(db: Db, keyCache: ProjectKeyCache) {
  const router = Router();

  router.get("/", async (_req, res) => {
    res.json({ data: await listProjects(db) });
  });

  router.post("/", validate(createProjectRequestSchema), async (_req, res) => {
    const { name } = validated(res, createProjectRequestSchema);
    res.status(201).json(await createProject(db, name));
  });

  router.post("/:projectId/rotate-keys", async (req, res) => {
    const id = z.uuid().safeParse(req.params.projectId);
    if (!id.success) throw new NotFoundError("Project not found");
    const project = await rotateProjectKeys(db, id.data);
    keyCache.evictProject(project.id);
    res.json(project);
  });

  return router;
}
