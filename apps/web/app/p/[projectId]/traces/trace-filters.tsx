"use client";

import { ListFilter, X } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useSetSearchParams } from "@/lib/use-search-params";
import { cn } from "@/lib/utils";

const FIELDS = [
  { key: "name", label: "Name", placeholder: "chat" },
  { key: "userId", label: "User ID", placeholder: "user_001" },
  { key: "sessionId", label: "Session ID", placeholder: "session id" },
  { key: "tags", label: "Tags", placeholder: "prod, beta (all must match)" },
] as const;

/** Exact-match filters in a popover, plus chips for the active ones and an errors toggle. */
export function TraceFilters() {
  const { params, set } = useSetSearchParams();
  const [open, setOpen] = useState(false);
  const active = FIELDS.filter((f) => params.get(f.key));
  const errorsOnly = params.get("hasError") === "true";

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm" className="font-normal">
            <ListFilter className="text-muted-foreground" />
            Filters
            {active.length > 0 ? (
              <Badge variant="secondary" className="px-1 tabular-nums">
                {active.length}
              </Badge>
            ) : null}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-80">
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              const updates: Record<string, string | null> = {};
              for (const f of FIELDS) updates[f.key] = String(form.get(f.key) ?? "").trim() || null;
              set(updates);
              setOpen(false);
            }}
          >
            {FIELDS.map((f) => (
              <div key={f.key} className="grid gap-1.5">
                <Label htmlFor={`filter-${f.key}`} className="text-xs">
                  {f.label}
                </Label>
                <Input
                  id={`filter-${f.key}`}
                  name={f.key}
                  defaultValue={params.get(f.key) ?? ""}
                  placeholder={f.placeholder}
                  className="h-8"
                />
              </div>
            ))}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  set(Object.fromEntries(FIELDS.map((f) => [f.key, null])));
                  setOpen(false);
                }}
              >
                Clear
              </Button>
              <Button type="submit" size="sm">
                Apply
              </Button>
            </div>
          </form>
        </PopoverContent>
      </Popover>

      <Button
        variant="outline"
        size="sm"
        aria-pressed={errorsOnly}
        onClick={() => set({ hasError: errorsOnly ? null : "true" })}
        className={cn(
          "font-normal",
          errorsOnly && "border-status-critical/60 bg-status-critical/10 text-status-critical",
        )}
      >
        Errors only
      </Button>

      {active.map((f) => (
        <Badge key={f.key} variant="secondary" className="h-7 gap-1 pr-1 font-normal">
          <span className="text-muted-foreground">{f.label}:</span>
          <span className="max-w-40 truncate">{params.get(f.key)}</span>
          <button
            type="button"
            aria-label={`Remove ${f.label} filter`}
            onClick={() => set({ [f.key]: null })}
            className="rounded-sm p-0.5 hover:bg-background"
          >
            <X className="size-3" />
          </button>
        </Badge>
      ))}
    </>
  );
}
