#syntax=docker/dockerfile:1

# --
# Base image with pnpm

FROM node:26-slim AS node_base

WORKDIR /app

RUN --mount=type=cache,id=npm,target=/root/.npm \
	npm install -g pnpm@12


# --
# Dependencies (discord-mel is installed from vendor/ until released on npm)

FROM node_base AS deps_dev

COPY --link package.json pnpm-lock.yaml ./
COPY --link vendor/ ./vendor/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
	pnpm install --frozen-lockfile --store-dir /pnpm/store

FROM node_base AS deps_prod

COPY --link package.json pnpm-lock.yaml ./
COPY --link vendor/ ./vendor/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
	pnpm install --frozen-lockfile --prod --store-dir /pnpm/store


# --
# Source code

FROM deps_dev AS source

COPY --link tsconfig.json tsconfig.build.json config.default.json ./
COPY --link src/ ./src/

# The state is kept in /app/data, mount a volume there
RUN mkdir -p data dist && chown node:node data dist


# --
# Dev image: compiles and starts the bot, `docker compose watch` syncs src/ and restarts it

FROM source AS app_dev

ENV NODE_ENV=development
USER node
CMD [ "sh", "-c", "node_modules/.bin/tsc -p tsconfig.build.json && exec node dist/index.js" ]


# --
# Prod image

FROM source AS build

RUN node_modules/.bin/tsc -p tsconfig.build.json

FROM node:26-slim AS app_prod

WORKDIR /app
ENV NODE_ENV=production

COPY --link --from=deps_prod /app/node_modules/ ./node_modules/
COPY --link package.json config.default.json ./
COPY --link --from=build /app/dist/ ./dist/
RUN mkdir -p data && chown node:node data

USER node
VOLUME /app/data
CMD [ "node", "dist/index.js" ]
