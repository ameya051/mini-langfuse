import type { ObservationType } from "@mini-langfuse/shared/api";
import { Box, CircleDot, ListTree, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

export const typeMeta: Record<
  ObservationType | "trace",
  { label: string; Icon: typeof Box; color: string; text: string }
> = {
  trace: { label: "Trace", Icon: ListTree, color: "var(--foreground)", text: "text-foreground" },
  span: { label: "Span", Icon: Box, color: "var(--type-span)", text: "text-type-span" },
  generation: {
    label: "Generation",
    Icon: Sparkles,
    color: "var(--type-generation)",
    text: "text-type-generation",
  },
  event: { label: "Event", Icon: CircleDot, color: "var(--type-event)", text: "text-type-event" },
};

export function TypeIcon({
  type,
  className,
}: {
  type: ObservationType | "trace";
  className?: string;
}) {
  const { Icon, label, text } = typeMeta[type];
  return <Icon className={cn("size-3.5 shrink-0", text, className)} aria-label={label} />;
}
