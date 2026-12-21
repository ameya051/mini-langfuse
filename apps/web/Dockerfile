# Build from the repo root: docker build -f apps/web/Dockerfile .
FROM oven/bun:1.4 AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json bun.lock ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
COPY packages/sdk-ts/package.json packages/sdk-ts/
COPY examples/ts-ai-sdk/package.json examples/ts-ai-sdk/
RUN bun install --frozen-lockfile
COPY tsconfig.base.json ./
COPY packages/shared ./packages/shared
COPY apps/web ./apps/web
RUN bun run --cwd apps/web build

FROM oven/bun:1.4 AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3001 HOSTNAME=0.0.0.0
# Standalone output: a minimal server plus only the node_modules it traces.
COPY --from=build /app/apps/web/.next/standalone ./
COPY --from=build /app/apps/web/.next/static ./apps/web/.next/static
USER bun
EXPOSE 3001
CMD ["bun", "apps/web/server.js"]
