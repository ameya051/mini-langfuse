import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import type { ProjectSummary, ProjectWithSecret } from "@mini-langfuse/shared";
import { ev, startTestApp, uid, type TestApp } from "./helpers";

let app: TestApp;

beforeAll(async () => {
  app = await startTestApp();
});
afterAll(async () => {
  await app.stop();
});
beforeEach(async () => {
  await app.reset();
});

const ingestWith = (p: ProjectWithSecret) =>
  app.ingest(
    { projectId: p.id, publicKey: p.publicKey, secretKey: p.secretKey },
    { batch: [ev("trace-create", { id: uid() })] },
  );

test("creates a project and returns its secret once", async () => {
  const created = await app.api<ProjectWithSecret>("/api/projects", { body: { name: " Demo " } });
  expect(created.status).toBe(201);
  expect(created.body.name).toBe("Demo");
  expect(created.body.publicKey).toStartWith("pk-lf-");
  expect(created.body.secretKey).toStartWith("sk-lf-");

  const list = await app.api<{ data: (ProjectSummary & { secretKey?: string })[] }>(
    "/api/projects",
  );
  expect(list.body.data).toHaveLength(1);
  expect(list.body.data[0]?.id).toBe(created.body.id);
  expect(list.body.data[0]?.secretKey).toBeUndefined();

  expect((await ingestWith(created.body)).status).toBe(207);
});

test("rejects an empty project name", async () => {
  const res = await app.api("/api/projects", { body: { name: "  " } });
  expect(res.status).toBe(400);
});

test("rotating keys disables the old pair at once and enables the new one", async () => {
  const { body: project } = await app.api<ProjectWithSecret>("/api/projects", {
    body: { name: "p" },
  });
  // Warm the SDK auth cache with the old keys.
  expect((await ingestWith(project)).body.successes).toHaveLength(1);

  const rotated = await app.api<ProjectWithSecret>(`/api/projects/${project.id}/rotate-keys`, {
    method: "POST",
  });
  expect(rotated.status).toBe(200);
  expect(rotated.body.id).toBe(project.id);
  expect(rotated.body.publicKey).not.toBe(project.publicKey);

  expect((await ingestWith(project)).status).toBe(401);
  expect((await ingestWith(rotated.body)).status).toBe(207);
});

test("rotating an unknown project is 404", async () => {
  const res = await app.api(`/api/projects/${crypto.randomUUID()}/rotate-keys`, {
    method: "POST",
  });
  expect(res.status).toBe(404);
  const bad = await app.api(`/api/projects/nope/rotate-keys`, { method: "POST" });
  expect(bad.status).toBe(404);
});
