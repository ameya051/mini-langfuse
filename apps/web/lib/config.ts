import "server-only";

/** The URL SDKs should send traces to, shown in setup snippets. */
export function ingestionUrl(): string {
  return (process.env.PUBLIC_API_URL ?? process.env.API_URL ?? "http://localhost:3000").replace(
    /\/$/,
    "",
  );
}
