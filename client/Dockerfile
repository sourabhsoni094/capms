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

FROM nginx:1.27-alpine AS prod
COPY --from=build /app/client/dist /usr/share/nginx/html
RUN printf 'server {\n listen 80;\n root /usr/share/nginx/html;\n location / { try_files $uri /index.html; }\n}\n' > /etc/nginx/conf.d/default.conf
