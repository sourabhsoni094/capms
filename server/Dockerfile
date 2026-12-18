FROM node:20-alpine AS base
WORKDIR /app
COPY package.json package-lock.json* ./
COPY packages/shared/package.json packages/shared/
COPY server/package.json server/
RUN npm ci --workspace server --workspace packages/shared --include-workspace-root=false || \
    npm install --workspace server --workspace packages/shared
COPY packages/shared packages/shared
COPY server server

FROM base AS dev
WORKDIR /app/server
ENV MONGOMS_DISABLE_POSTINSTALL=1
CMD ["node", "--watch", "src/server.js"]

FROM base AS prod
WORKDIR /app/server
ENV NODE_ENV=production
RUN npm prune --omit=dev --workspace server
# Used when files are stored locally. Mount a volume here, or use S3-compatible storage.
RUN mkdir -p uploads && chown node:node uploads
USER node
EXPOSE 5000
CMD ["node", "src/server.js"]
