import type { Metadata } from "next";
import { DateRangePicker } from "@/components/date-range-picker";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { SearchInput } from "@/components/search-input";
import { api } from "@/lib/api";
import { pageParam, type ListSearchParams } from "@/lib/list-params";
import { resolveRange } from "@/lib/ranges";
import { NoTracesYet } from "../no-traces-yet";
import { TraceFilters } from "./trace-filters";
import { TracesTable } from "./traces-table";

export const metadata: Metadata = { title: "Traces" };

export default async function TracesPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<ListSearchParams>;
}) {
  const { projectId } = await params;
  const sp = await searchParams;
  const range = resolveRange(sp, "all");

  const result = await api.listTraces(projectId, {
    page: pageParam(sp.page),
    limit: 50,
    from: range.from,
    to: range.to,
    name: sp.name,
    userId: sp.userId,
    sessionId: sp.sessionId,
    tags: sp.tags
      ?.split(",")
      .map((t) => t.trim())
      .filter(Boolean),
    hasError: sp.hasError === "true" ? true : undefined,
    search: sp.search,
  });

  const filtered = [
    "name",
    "userId",
    "sessionId",
    "tags",
    "hasError",
    "search",
    "range",
    "from",
  ].some((k) => sp[k]);
  if (result.meta.totalItems === 0 && !filtered) {
    return (
      <>
        <PageHeader title="Traces" />
        <NoTracesYet projectId={projectId} />
      </>
    );
  }

  return (
    <>
      <PageHeader title="Traces" description="Every request your app recorded, newest first." />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SearchInput placeholder="Search id, name, input, output" className="w-full sm:w-72" />
        <TraceFilters />
        <div className="ml-auto">
          <DateRangePicker label={range.label} activeKey={range.key} allowAll />
        </div>
      </div>
      <TracesTable projectId={projectId} data={result.data} />
      <Pagination meta={result.meta} noun="traces" />
    </>
  );
}
