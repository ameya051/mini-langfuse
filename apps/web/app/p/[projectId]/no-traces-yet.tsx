import { Sparkles } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/empty-state";
import { SetupSnippet } from "@/components/setup-snippet";
import { api } from "@/lib/api";
import { ingestionUrl } from "@/lib/config";

/** Empty state for a project that has never received a trace: how to send the first one. */
export async function NoTracesYet({ projectId }: { projectId: string }) {
  const project = (await api.listProjects()).find((p) => p.id === projectId);
  return (
    <EmptyState icon={<Sparkles />} title="No traces yet">
      <p className="mb-4">
        Add the SDK to your app and send a trace. It shows up here within a second or two. The
        secret key was shown when the project was created; lost it?{" "}
        <Link href={`/p/${projectId}/settings`} className="underline underline-offset-4">
          Rotate the keys
        </Link>
        .
      </p>
      <div className="text-left">
        <SetupSnippet baseUrl={ingestionUrl()} publicKey={project?.publicKey ?? "pk-lf-..."} />
      </div>
    </EmptyState>
  );
}
