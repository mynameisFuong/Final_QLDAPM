### Base image with the pinned Node.js version
FROM node:22.22.2-bookworm-slim AS base
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*

### Install all dependencies (needed to build)
FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci

### Build the application
FROM base AS build
COPY package.json package-lock.json ./
COPY --from=deps /app/node_modules ./node_modules
COPY prisma ./prisma
RUN npx prisma generate
COPY . .
RUN npm run build

### Install only production dependencies
FROM base AS prod-deps
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY prisma ./prisma
RUN npx prisma generate

### Final runtime image
FROM base AS runtime
ENV NODE_ENV=production
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 python3-pip python3-venv \
    && rm -rf /var/lib/apt/lists/* \
    && python3 -m venv /opt/tiktok-api
COPY python/requirements-tiktok.txt ./python/requirements-tiktok.txt
RUN /opt/tiktok-api/bin/pip install --no-cache-dir -r ./python/requirements-tiktok.txt \
    && /opt/tiktok-api/bin/python -m playwright install --with-deps chromium
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY prisma ./prisma
COPY python ./python
COPY package.json ./
COPY docker/entrypoint.sh ./docker/entrypoint.sh
# Strip CR in case the build context came from a CRLF (Windows) checkout.
RUN sed -i 's/\r$//' ./docker/entrypoint.sh && chmod +x ./docker/entrypoint.sh

EXPOSE 3000
ENTRYPOINT ["./docker/entrypoint.sh"]
