# Production Dockerfile for ZTransit Backend (@ztransit/api)
# Build context must be the repository root (d:\ZTransit) so npm workspaces resolve @ztransit/shared.

FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json

RUN npm ci --workspace=@ztransit/shared --workspace=@ztransit/api --include-workspace-root=false

COPY packages/shared ./packages/shared
COPY apps/api ./apps/api

RUN npm --workspace=@ztransit/shared run build && npm --workspace=@ztransit/api run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json

RUN npm ci --omit=dev --workspace=@ztransit/shared --workspace=@ztransit/api --include-workspace-root=false

COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/apps/api/dist ./apps/api/dist

EXPOSE 3000
CMD ["node", "apps/api/dist/server.js"]
