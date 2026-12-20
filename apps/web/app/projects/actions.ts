"use server";

import { revalidatePath } from "next/cache";
import { createProjectRequestSchema, type ProjectWithSecret } from "@mini-langfuse/shared/api";
import { api, ApiError } from "@/lib/api";

export type ProjectActionState = { error?: string; project?: ProjectWithSecret };

export async function createProjectAction(
  _prev: ProjectActionState,
  form: FormData,
): Promise<ProjectActionState> {
  const parsed = createProjectRequestSchema.safeParse({ name: form.get("name") });
  if (!parsed.success) return { error: "Give the project a name (up to 100 characters)." };
  try {
    const project = await api.createProject(parsed.data.name);
    revalidatePath("/", "layout");
    return { project };
  } catch (err) {
    return { error: err instanceof ApiError ? err.message : "Could not create the project." };
  }
}

export async function rotateKeysAction(projectId: string): Promise<ProjectActionState> {
  try {
    const project = await api.rotateKeys(projectId);
    revalidatePath(`/p/${projectId}/settings`);
    return { project };
  } catch (err) {
    return { error: err instanceof ApiError ? err.message : "Could not rotate the keys." };
  }
}
