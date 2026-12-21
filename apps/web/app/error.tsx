"use client";

import { Button } from "@/components/ui/button";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="flex min-h-[60vh] flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-xl font-semibold">Something went wrong</h1>
      <p className="max-w-md text-sm text-muted-foreground">{error.message}</p>
      {error.digest ? (
        <p className="font-mono text-xs text-muted-foreground">ref {error.digest}</p>
      ) : null}
      <Button variant="outline" onClick={reset}>
        Try again
      </Button>
    </main>
  );
}
