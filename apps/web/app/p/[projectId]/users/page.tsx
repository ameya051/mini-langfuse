import type { Metadata } from "next";
import { DateRangePicker } from "@/components/date-range-picker";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { SearchInput } from "@/components/search-input";
import { api } from "@/lib/api";
import { pageParam, type ListSearchParams } from "@/lib/list-params";
import { resolveRange } from "@/lib/ranges";
import { UsersTable } from "./users-table";

export const metadata: Metadata = { title: "Users" };

export default async function UsersPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<ListSearchParams>;
}) {
  const { projectId } = await params;
  const sp = await searchParams;
  const range = resolveRange(sp, "all");
  const result = await api.listUsers(projectId, {
    page: pageParam(sp.page),
    limit: 50,
    from: range.from,
    to: range.to,
    search: sp.search,
  });

  return (
    <>
      <PageHeader
        title="Users"
        description="End users of your app, by the userId on their traces."
      />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SearchInput placeholder="Search user id" className="w-full sm:w-72" />
        <div className="ml-auto">
          <DateRangePicker label={range.label} activeKey={range.key} allowAll />
        </div>
      </div>
      <UsersTable projectId={projectId} data={result.data} />
      <Pagination meta={result.meta} noun="users" />
    </>
  );
}
