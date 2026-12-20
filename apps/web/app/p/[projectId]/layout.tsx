import { notFound } from "next/navigation";
import { AppSidebar } from "@/components/app-sidebar";
import { api } from "@/lib/api";

export default async function ProjectLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const projects = await api.listProjects();
  const project = projects.find((p) => p.id === projectId);
  if (!project) notFound();

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <AppSidebar project={project} projects={projects} />
      <main className="min-w-0 flex-1 p-4 md:p-6">{children}</main>
    </div>
  );
}
