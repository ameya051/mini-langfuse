import "server-only";
import { notFound, redirect } from "next/navigation";
import type {
  ApiErrorBody,
  LoginResponse,
  MeResponse,
  ModelMetricsResponse,
  OverviewMetrics,
  Paginated,
  ProjectSummary,
  ProjectWithSecret,
  SessionDetail,
  SessionListItem,
  SessionListQuery,
  TraceDetail,
  TraceListItem,
  TraceListQuery,
  UserListItem,
  UserListQuery,
} from "@mini-langfuse/shared/api";
import { getSessionToken } from "./session";

/**
 * Typed client for the Express read API. Server-only: it forwards the session token from
 * the httpOnly cookie, so the browser never holds an API credential. All request and
 * response shapes come from `@mini-langfuse/shared/api`.
 */

const API_URL = (process.env.API_URL ?? "http://localhost:3000").replace(/\/$/, "");

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: Partial<ApiErrorBody>,
  ) {
    super(body.message ?? `API request failed with ${status}`);
    this.name = "ApiError";
  }
}

type QueryValue = string | number | boolean | string[] | undefined | null;

type RequestOptions = {
  method?: "GET" | "POST";
  projectId?: string;
  query?: Record<string, QueryValue>;
  body?: unknown;
  /** Send the session token (default). Login is the only call without it. */
  auth?: boolean;
};

export function toSearchParams(query: Record<string, QueryValue> = {}): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue;
    if (Array.isArray(value)) {
      if (value.length > 0) params.set(key, value.join(","));
    } else params.set(key, String(value));
  }
  return params;
}

async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const auth = opts.auth ?? true;
  const token = auth ? await getSessionToken() : undefined;
  if (auth && !token) redirect("/login");

  const qs = toSearchParams(opts.query).toString();
  const headers: Record<string, string> = { accept: "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  if (opts.projectId) headers["x-project-id"] = opts.projectId;
  if (opts.body !== undefined) headers["content-type"] = "application/json";

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}${qs ? `?${qs}` : ""}`, {
      method: opts.method ?? "GET",
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      cache: "no-store",
    });
  } catch (err) {
    throw new ApiError(503, {
      error: "api_unreachable",
      message: `Cannot reach the API at ${API_URL}. Is it running? (${(err as Error).message})`,
    });
  }

  if (res.ok) return (await res.json()) as T;

  const body = (await res.json().catch(() => ({}))) as Partial<ApiErrorBody>;
  if (res.status === 401 && auth) redirect("/login?expired=1");
  if (res.status === 404 && (opts.method ?? "GET") === "GET") notFound();
  throw new ApiError(res.status, body);
}

export const api = {
  /** Returns null on wrong credentials instead of throwing. */
  async login(email: string, password: string): Promise<LoginResponse | null> {
    try {
      return await request<LoginResponse>("/api/auth/login", {
        method: "POST",
        body: { email, password },
        auth: false,
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return null;
      throw err;
    }
  },
  me: () => request<MeResponse>("/api/auth/me"),

  listProjects: () => request<{ data: ProjectSummary[] }>("/api/projects").then((r) => r.data),
  createProject: (name: string) =>
    request<ProjectWithSecret>("/api/projects", { method: "POST", body: { name } }),
  rotateKeys: (projectId: string) =>
    request<ProjectWithSecret>(`/api/projects/${encodeURIComponent(projectId)}/rotate-keys`, {
      method: "POST",
    }),

  listTraces: (projectId: string, query: TraceListQuery) =>
    request<Paginated<TraceListItem>>("/api/traces", { projectId, query }),
  getTrace: (projectId: string, traceId: string) =>
    request<TraceDetail>(`/api/traces/${encodeURIComponent(traceId)}`, { projectId }),

  listSessions: (projectId: string, query: SessionListQuery) =>
    request<Paginated<SessionListItem>>("/api/sessions", { projectId, query }),
  getSession: (projectId: string, sessionId: string) =>
    request<SessionDetail>(`/api/sessions/${encodeURIComponent(sessionId)}`, { projectId }),

  listUsers: (projectId: string, query: UserListQuery) =>
    request<Paginated<UserListItem>>("/api/users", { projectId, query }),

  overview: (projectId: string, range: { from: string; to: string }) =>
    request<OverviewMetrics>("/api/metrics/overview", { projectId, query: range }),
  modelUsage: (projectId: string, range: { from: string; to: string }) =>
    request<ModelMetricsResponse>("/api/metrics/models", { projectId, query: range }),
};
