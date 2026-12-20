"use client";

import { Search, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { useSetSearchParams } from "@/lib/use-search-params";
import { cn } from "@/lib/utils";

/** A text filter bound to one URL param, applied on Enter or after a short pause. */
export function SearchInput({
  param = "search",
  placeholder = "Search…",
  className,
}: {
  param?: string;
  placeholder?: string;
  className?: string;
}) {
  const { params, set } = useSetSearchParams();
  const current = params.get(param) ?? "";
  const [value, setValue] = useState(current);

  useEffect(() => setValue(current), [current]);
  useEffect(() => {
    if (value === current) return;
    const id = setTimeout(() => set({ [param]: value.trim() || null }), 400);
    return () => clearTimeout(id);
  }, [value, current, param, set]);

  return (
    <div className={cn("relative", className)}>
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") set({ [param]: value.trim() || null });
        }}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-8 pr-7 pl-8"
      />
      {value ? (
        <button
          type="button"
          aria-label="Clear"
          onClick={() => {
            setValue("");
            set({ [param]: null });
          }}
          className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}
