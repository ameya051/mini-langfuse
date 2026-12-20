import { asc, eq } from "drizzle-orm";
import type { ProjectSummary, ProjectWithSecret } from "@mini-langfuse/shared";
import { projects, type Db, type Project } from "@mini-langfuse/shared/db";
import { NotFoundError } from "../errors";
import { generateKeyPair, hashSecret } from "../lib/keys";

const summary = (p: Pick<Project, "id" | "name" | "publicKey" | "createdAt">): ProjectSummary => ({
  id: p.id,
  name: p.name,
  publicKey: p.publicKey,
  createdAt: p.createdAt.toISOString(),
});

const columns = {
  id: projects.id,
  name: projects.name,
  publicKey: projects.publicKey,
  createdAt: projects.createdAt,
};

export async function listProjects(db: Db): Promise<ProjectSummary[]> {
  const rows = await db.select(columns).from(projects).orderBy(asc(projects.createdAt));
  return rows.map(summary);
}

export async function createProject(db: Db, name: string): Promise<ProjectWithSecret> {
  const { publicKey, secretKey } = generateKeyPair();
  const [row] = await db
    .insert(projects)
    .values({ name, publicKey, secretKeyHash: hashSecret(secretKey) })
    .returning(columns);
  return { ...summary(row!), secretKey };
}

/** Issues a new key pair. The old keys stop working immediately. */
export async function rotateProjectKeys(db: Db, projectId: string): Promise<ProjectWithSecret> {
  const { publicKey, secretKey } = generateKeyPair();
  const [row] = await db
    .update(projects)
    .set({ publicKey, secretKeyHash: hashSecret(secretKey) })
    .where(eq(projects.id, projectId))
    .returning(columns);
  if (!row) throw new NotFoundError("Project not found");
  return { ...summary(row), secretKey };
}
