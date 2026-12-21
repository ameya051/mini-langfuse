import type { NextConfig } from "next";

const config: NextConfig = {
  // The shared package ships TypeScript source.
  transpilePackages: ["@mini-langfuse/shared"],
  // Self-contained server bundle for the Docker image.
  output: "standalone",
  outputFileTracingRoot: new URL("../..", import.meta.url).pathname,
  poweredByHeader: false,
  // Don't write AGENTS.md files into the app on `next dev` / `next build`.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default config;
