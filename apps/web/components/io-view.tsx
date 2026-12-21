"use client";

import { Braces, MessageSquare } from "lucide-react";
import { useState } from "react";
import { CopyButton } from "@/components/copy-button";
import { JsonViewer } from "@/components/json-viewer";
import { asChatMessages, type ChatMessage } from "@/lib/messages";
import { cn } from "@/lib/utils";

const roleStyles: Record<string, string> = {
  user: "ml-8 bg-primary text-primary-foreground",
  assistant: "mr-8 bg-muted",
  system: "border border-dashed bg-transparent text-muted-foreground",
  tool: "mr-8 border bg-transparent",
};

function Bubble({ message }: { message: ChatMessage }) {
  return (
    <div className={cn("grid gap-1 rounded-lg px-3 py-2", roleStyles[message.role] ?? "border")}>
      <span className="text-[11px] font-medium tracking-wide uppercase opacity-70">
        {message.role}
      </span>
      {message.text !== null ? (
        <p className="text-sm break-words whitespace-pre-wrap">{message.text}</p>
      ) : null}
      {message.extra ? (
        <div className="rounded-md bg-background/60 p-2 text-foreground">
          <JsonViewer value={message.extra} openDepth={1} />
        </div>
      ) : null}
    </div>
  );
}

/**
 * Renders an input or output payload: chat messages as bubbles, text as text, anything
 * else as a JSON tree. Chat payloads can be flipped to raw JSON.
 */
export function IOView({ label, value }: { label: string; value: unknown }) {
  const messages = asChatMessages(value);
  const [raw, setRaw] = useState(false);
  const copyText = typeof value === "string" ? value : JSON.stringify(value, null, 2);

  return (
    <section className="grid gap-2">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-medium text-muted-foreground">{label}</h3>
        <div className="flex items-center">
          {messages ? (
            <button
              type="button"
              onClick={() => setRaw((r) => !r)}
              className="inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs text-muted-foreground hover:text-foreground"
            >
              {raw ? <MessageSquare className="size-3.5" /> : <Braces className="size-3.5" />}
              {raw ? "Chat view" : "JSON"}
            </button>
          ) : null}
          {value !== null && value !== undefined ? (
            <CopyButton value={copyText ?? ""} label={`Copy ${label.toLowerCase()}`} />
          ) : null}
        </div>
      </div>
      <div className="rounded-lg border bg-card p-3">
        {value === null || value === undefined ? (
          <span className="text-sm text-muted-foreground">No {label.toLowerCase()}</span>
        ) : messages && !raw ? (
          <div className="grid gap-2">
            {messages.map((m, i) => (
              <Bubble key={i} message={m} />
            ))}
          </div>
        ) : typeof value === "string" ? (
          <p className="text-sm break-words whitespace-pre-wrap">{value}</p>
        ) : (
          <JsonViewer value={value} />
        )}
      </div>
    </section>
  );
}
