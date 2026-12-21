"use client";

import { Calendar as CalendarIcon, Check } from "lucide-react";
import { useState } from "react";
import type { DateRange } from "react-day-picker";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { RANGE_PRESETS } from "@/lib/ranges";
import { useSetSearchParams } from "@/lib/use-search-params";
import { cn } from "@/lib/utils";

const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const fromYmd = (s: string | null) => {
  if (!s) return undefined;
  const [y, m, d] = s.split("-").map(Number);
  return y && m && d ? new Date(y, m - 1, d) : undefined;
};

/** Preset ranges plus a custom calendar range, stored in the URL. */
export function DateRangePicker({
  label,
  activeKey,
  allowAll = false,
}: {
  label: string;
  activeKey: string;
  allowAll?: boolean;
}) {
  const { params, set } = useSetSearchParams();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<DateRange | undefined>(() => ({
    from: fromYmd(params.get("from")),
    to: fromYmd(params.get("to")),
  }));

  const presets = allowAll ? [...RANGE_PRESETS, { key: "all", label: "All time" }] : RANGE_PRESETS;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="font-normal">
          <CalendarIcon className="text-muted-foreground" />
          {label}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-auto flex-col gap-3 p-3 sm:flex-row">
        <ul className="grid content-start gap-0.5 sm:w-36">
          {presets.map((p) => (
            <li key={p.key}>
              <button
                type="button"
                onClick={() => {
                  set({ range: p.key, from: null, to: null });
                  setOpen(false);
                }}
                className={cn(
                  "flex w-full items-center justify-between rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent",
                  activeKey === p.key && "font-medium",
                )}
              >
                {p.label}
                {activeKey === p.key ? <Check className="size-3.5" /> : null}
              </button>
            </li>
          ))}
        </ul>
        <div className="grid gap-2 sm:border-l sm:pl-3">
          <Calendar
            mode="range"
            numberOfMonths={1}
            selected={draft}
            onSelect={setDraft}
            defaultMonth={draft?.from}
            disabled={{ after: new Date() }}
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">Days are in UTC</span>
            <Button
              size="sm"
              disabled={!draft?.from}
              onClick={() => {
                if (!draft?.from) return;
                set({ range: null, from: ymd(draft.from), to: ymd(draft.to ?? draft.from) });
                setOpen(false);
              }}
            >
              Apply
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
