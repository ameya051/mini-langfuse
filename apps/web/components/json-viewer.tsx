"use client";

import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";

/** Collapsible JSON tree. Objects deeper than `openDepth` start collapsed. */
export function JsonViewer({ value, openDepth = 2 }: { value: unknown; openDepth?: number }) {
  return (
    <div className="overflow-x-auto font-mono text-xs leading-relaxed">
      <Node value={value} depth={0} openDepth={openDepth} />
    </div>
  );
}

function Node({
  name,
  value,
  depth,
  openDepth,
}: {
  name?: string;
  value: unknown;
  depth: number;
  openDepth: number;
}) {
  const isArray = Array.isArray(value);
  const isObject = typeof value === "object" && value !== null;
  const [open, setOpen] = useState(depth < openDepth);
  const label = name !== undefined ? <span className="text-muted-foreground">{name}: </span> : null;

  if (!isObject) {
    return (
      <div className="pl-4">
        {label}
        <Primitive value={value} />
      </div>
    );
  }

  const entries = isArray
    ? (value as unknown[]).map((v, i) => [String(i), v] as const)
    : Object.entries(value as Record<string, unknown>);
  const [openBr, closeBr] = isArray ? ["[", "]"] : ["{", "}"];

  if (entries.length === 0) {
    return (
      <div className="pl-4">
        {label}
        <span className="text-muted-foreground">
          {openBr}
          {closeBr}
        </span>
      </div>
    );
  }

  return (
    <div className={cn(depth > 0 && "pl-4")}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="-ml-4 inline-flex items-center hover:text-foreground"
        aria-expanded={open}
      >
        <ChevronRight
          className={cn("size-3.5 text-muted-foreground transition-transform", open && "rotate-90")}
        />
        {label}
        <span className="text-muted-foreground">
          {openBr}
          {open ? "" : ` ${entries.length} ${isArray ? "items" : "keys"} ${closeBr}`}
        </span>
      </button>
      {open ? (
        <>
          {entries.map(([k, v]) => (
            <Node
              key={k}
              name={isArray ? undefined : k}
              value={v}
              depth={depth + 1}
              openDepth={openDepth}
            />
          ))}
          <div className="text-muted-foreground">{closeBr}</div>
        </>
      ) : null}
    </div>
  );
}

function Primitive({ value }: { value: unknown }) {
  if (value === null || value === undefined)
    return <span className="text-muted-foreground">null</span>;
  if (typeof value === "string") {
    return (
      <span className="break-words whitespace-pre-wrap text-type-event">&quot;{value}&quot;</span>
    );
  }
  if (typeof value === "number") return <span className="text-type-span">{value}</span>;
  if (typeof value === "boolean")
    return <span className="text-type-generation">{String(value)}</span>;
  return <span>{String(value)}</span>;
}
