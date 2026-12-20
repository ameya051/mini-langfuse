/** Shared parsing of list-page search params. */
export type ListSearchParams = Record<string, string | undefined>;

export function pageParam(v: string | undefined): number | undefined {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}
