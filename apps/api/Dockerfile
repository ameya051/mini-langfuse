# Build from the repo root: docker build -f apps/api/Dockerfile .
FROM oven/bun:1.4 AS deps
WORKDIR /app
COPY package.json bun.lock ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
COPY packages/sdk-ts/package.json packages/sdk-ts/
COPY examples/ts-ai-sdk/package.json examples/ts-ai-sdk/
RUN bun install --frozen-lockfile --production

FROM oven/bun:1.4 AS runtime
WORKDIR /app
ENV NODE_ENV=production PORT=3000
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=deps /app/packages/shared/node_modules ./packages/shared/node_modules
COPY package.json ./
COPY packages/shared ./packages/shared
COPY apps/api ./apps/api
USER bun
EXPOSE 3000
# Apply migrations (idempotent), then serve.
CMD ["sh", "-c", "bun packages/shared/src/db/migrate.ts && exec bun apps/api/src/index.ts"]
