"use client";

import type { ProjectWithSecret } from "@mini-langfuse/shared/api";
import { TriangleAlert } from "lucide-react";
import { CopyButton } from "@/components/copy-button";
import { SetupSnippet } from "@/components/setup-snippet";

/** Shows a freshly issued key pair. The secret can't be retrieved again later. */
export function NewKeys({ project, baseUrl }: { project: ProjectWithSecret; baseUrl: string }) {
  return (
    <div className="grid gap-4">
      <div className="flex items-start gap-2 rounded-md border border-status-warning/50 bg-status-warning/10 p-3 text-sm">
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-status-warning" aria-hidden />
        <p>
          <span className="font-medium">Copy the secret key now.</span> Only its hash is stored, so
          it can&apos;t be shown again. Lost it? Rotate the keys in Settings.
        </p>
      </div>
      <KeyRow label="Public key" value={project.publicKey} />
      <KeyRow label="Secret key" value={project.secretKey} />
      <SetupSnippet baseUrl={baseUrl} publicKey={project.publicKey} secretKey={project.secretKey} />
    </div>
  );
}

export function KeyRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-1">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <div className="flex items-center gap-1 rounded-md border bg-muted/40 pl-3">
        <code className="flex-1 truncate py-1.5 font-mono text-xs">{value}</code>
        <CopyButton value={value} label={`Copy ${label.toLowerCase()}`} />
      </div>
    </div>
  );
}
