import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { KeyRow } from "@/components/new-keys";
import { PageHeader } from "@/components/page-header";
import { SetupSnippet } from "@/components/setup-snippet";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api";
import { ingestionUrl } from "@/lib/config";
import { RotateKeys } from "./rotate-keys";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const project = (await api.listProjects()).find((p) => p.id === projectId);
  if (!project) notFound();
  const baseUrl = ingestionUrl();

  return (
    <div className="max-w-3xl">
      <PageHeader title="Settings" description={project.name} />
      <div className="grid gap-4">
        <Card>
          <CardHeader>
            <CardTitle>API keys</CardTitle>
            <CardDescription>
              SDKs authenticate with the public key and the secret key. The secret is stored only as
              a hash, so it can&apos;t be shown again: rotate to get a new pair.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <KeyRow label="Public key" value={project.publicKey} />
            <KeyRow label="Project ID" value={project.id} />
            <RotateKeys projectId={project.id} baseUrl={baseUrl} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Send traces</CardTitle>
            <CardDescription>Point any SDK at {baseUrl}.</CardDescription>
          </CardHeader>
          <CardContent>
            <SetupSnippet baseUrl={baseUrl} publicKey={project.publicKey} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
