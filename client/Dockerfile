FROM node:20-alpine AS base
WORKDIR /app
COPY package.json package-lock.json* ./
COPY packages/shared/package.json packages/shared/
COPY client/package.json client/
RUN npm ci --workspace client --workspace packages/shared --include-workspace-root=false || \
    npm install --workspace client --workspace packages/shared
COPY packages/shared packages/shared
COPY client client

FROM base AS dev
WORKDIR /app/client
CMD ["npx", "vite", "--host", "0.0.0.0"]

FROM base AS build
WORKDIR /app/client
RUN npx vite build

FROM caddy:2-alpine AS prod
COPY docker/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/client/dist /srv
