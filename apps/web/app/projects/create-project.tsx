"use client";

import { useActionState } from "react";
import Link from "next/link";
import { ArrowRight, LoaderCircle, Plus } from "lucide-react";
import { NewKeys } from "@/components/new-keys";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createProjectAction, type ProjectActionState } from "./actions";

export function CreateProject({ baseUrl }: { baseUrl: string }) {
  const [state, action, pending] = useActionState<ProjectActionState, FormData>(
    createProjectAction,
    {},
  );

  if (state.project) {
    return (
      <div className="grid gap-4">
        <p className="text-sm">
          Created <span className="font-medium">{state.project.name}</span>.
        </p>
        <NewKeys project={state.project} baseUrl={baseUrl} />
        <Button asChild className="w-fit">
          <Link href={`/p/${state.project.id}/traces`}>
            I&apos;ve saved the keys, open the project <ArrowRight />
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <form action={action} className="grid gap-2">
      <div className="flex gap-2">
        <Input
          name="name"
          placeholder="Project name, e.g. Web Memory Agent"
          required
          maxLength={100}
        />
        <Button type="submit" disabled={pending}>
          {pending ? <LoaderCircle className="animate-spin" /> : <Plus />}
          Create
        </Button>
      </div>
      {state.error ? <p className="text-sm text-destructive">{state.error}</p> : null}
    </form>
  );
}
