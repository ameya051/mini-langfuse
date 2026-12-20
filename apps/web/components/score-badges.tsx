import type { ScoreSummary } from "@mini-langfuse/shared/api";
import { Badge } from "@/components/ui/badge";

const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(2));

export function ScoreBadges({ scores }: { scores: ScoreSummary[] }) {
  if (scores.length === 0) return <span className="text-muted-foreground">–</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {scores.map((s) => (
        <Badge
          key={s.name}
          variant="outline"
          className="font-normal"
          title={s.count > 1 ? `Average of ${s.count} scores` : undefined}
        >
          <span className="text-muted-foreground">{s.name}</span>
          <span className="font-medium tabular-nums">
            {s.value !== null ? fmt(s.value) : (s.stringValue ?? "–")}
          </span>
        </Badge>
      ))}
    </div>
  );
}
