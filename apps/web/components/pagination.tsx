"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/format";
import { useSetSearchParams } from "@/lib/use-search-params";

type Meta = { page: number; limit: number; totalItems: number; totalPages: number };

export function Pagination({ meta, noun = "items" }: { meta: Meta; noun?: string }) {
  const { set, pending } = useSetSearchParams();
  const first = meta.totalItems === 0 ? 0 : (meta.page - 1) * meta.limit + 1;
  const last = Math.min(meta.page * meta.limit, meta.totalItems);

  return (
    <div className="flex items-center justify-between gap-2 px-1 py-3 text-sm text-muted-foreground">
      <span>
        {formatNumber(first)}–{formatNumber(last)} of {formatNumber(meta.totalItems)} {noun}
      </span>
      <div className="flex items-center gap-1">
        <span className="mr-2 tabular-nums">
          Page {meta.page} of {formatNumber(meta.totalPages)}
        </span>
        <Button
          variant="outline"
          size="icon-sm"
          aria-label="Previous page"
          disabled={meta.page <= 1 || pending}
          onClick={() => set({ page: String(meta.page - 1) })}
        >
          <ChevronLeft />
        </Button>
        <Button
          variant="outline"
          size="icon-sm"
          aria-label="Next page"
          disabled={meta.page >= meta.totalPages || pending}
          onClick={() => set({ page: String(meta.page + 1) })}
        >
          <ChevronRight />
        </Button>
      </div>
    </div>
  );
}
