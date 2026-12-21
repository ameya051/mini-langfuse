"use client";

import { format, formatDistanceToNowStrict } from "date-fns";
import { useEffect, useState } from "react";

/**
 * A timestamp in the viewer's time zone. The server renders UTC; the browser re-renders in
 * local time after mount, so there's no hydration mismatch.
 */
export function LocalTime({
  iso,
  pattern = "MMM d, HH:mm:ss",
  relative = false,
  className,
}: {
  iso: string;
  pattern?: string;
  relative?: boolean;
  className?: string;
}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const date = new Date(iso);
  const text = !mounted
    ? `${iso.slice(0, 16).replace("T", " ")} UTC`
    : relative
      ? `${formatDistanceToNowStrict(date)} ago`
      : format(date, pattern);
  return (
    <time dateTime={iso} title={mounted ? date.toString() : iso} className={className}>
      {text}
    </time>
  );
}
