"use client";

import { useState, useTransition } from "react";
import type { ProjectWithSecret } from "@mini-langfuse/shared/api";
import { LoaderCircle, RefreshCw } from "lucide-react";
import { rotateKeysAction } from "@/app/projects/actions";
import { NewKeys } from "@/components/new-keys";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

export function RotateKeys({ projectId, baseUrl }: { projectId: string; baseUrl: string }) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string>();
  const [issued, setIssued] = useState<ProjectWithSecret>();

  return (
    <div className="grid gap-4">
      {issued ? <NewKeys project={issued} baseUrl={baseUrl} /> : null}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button variant="outline" className="w-fit">
            <RefreshCw /> Rotate keys
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rotate API keys?</DialogTitle>
            <DialogDescription>
              A new public and secret key are issued and the current pair stops working right away.
              Apps still using the old keys will fail to send traces until you update them.
            </DialogDescription>
          </DialogHeader>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="ghost">Cancel</Button>
            </DialogClose>
            <Button
              variant="destructive"
              disabled={pending}
              onClick={() =>
                startTransition(async () => {
                  const result = await rotateKeysAction(projectId);
                  if (result.project) {
                    setIssued(result.project);
                    setError(undefined);
                    setOpen(false);
                  } else setError(result.error);
                })
              }
            >
              {pending ? <LoaderCircle className="animate-spin" /> : null}
              Rotate keys
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
