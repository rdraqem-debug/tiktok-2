# One image for the API, the worker and the web app: the monorepo is built once
# and each service runs its own entry point.
FROM node:22-bookworm-slim

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
ENV NEXT_TELEMETRY_DISABLED=1

RUN corepack enable && corepack prepare pnpm@12.30.1 --activate
WORKDIR /app

# Dependencies first, so a source change does not reinstall them.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json tsconfig.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/db/package.json packages/db/
COPY packages/tiktok/package.json packages/tiktok/
COPY packages/rules/package.json packages/rules/
COPY packages/ai/package.json packages/ai/
COPY packages/agents/package.json packages/agents/
COPY packages/coupons/package.json packages/coupons/
COPY packages/crm/package.json packages/crm/
COPY packages/reporting/package.json packages/reporting/
COPY packages/whatsapp/package.json packages/whatsapp/
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm build:server && pnpm --filter @raqeem/web build

EXPOSE 3000 3001
CMD ["node", "apps/api/dist/main.js"]
