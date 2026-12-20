import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api";
import { ingestionUrl } from "@/lib/config";
import { CreateProject } from "./create-project";

export const metadata: Metadata = { title: "Projects" };

export default async function ProjectsPage() {
  const projects = await api.listProjects();

  return (
    <main className="mx-auto grid max-w-2xl gap-6 p-6 py-12">
      <div className="flex items-center justify-between">
        <Logo className="text-lg" />
        <ThemeToggle />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Create a project</CardTitle>
          <CardDescription>
            A project is an isolated workspace with its own API keys. Use one per app or
            environment.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <CreateProject baseUrl={ingestionUrl()} />
        </CardContent>
      </Card>

      {projects.length > 0 ? (
        <Card className="gap-0 py-0">
          <ul className="divide-y">
            {projects.map((p) => (
              <li key={p.id}>
                <Link
                  href={`/p/${p.id}`}
                  className="flex items-center justify-between px-5 py-3 transition-colors hover:bg-muted/50"
                >
                  <span className="grid gap-0.5">
                    <span className="font-medium">{p.name}</span>
                    <span className="font-mono text-xs text-muted-foreground">{p.publicKey}</span>
                  </span>
                  <ChevronRight className="size-4 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </main>
  );
}
