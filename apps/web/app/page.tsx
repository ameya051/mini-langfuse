import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { api } from "@/lib/api";
import { PROJECT_COOKIE } from "@/lib/session";

/** Sends the user to their last project, else the first one, else project creation. */
export default async function Home() {
  const projects = await api.listProjects();
  if (projects.length === 0) redirect("/projects");
  const last = (await cookies()).get(PROJECT_COOKIE)?.value;
  const target = projects.find((p) => p.id === last) ?? projects[0]!;
  redirect(`/p/${target.id}`);
}
