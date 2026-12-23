### Base image with the pinned Node.js version
FROM node:22.22.2-bookworm-slim AS base
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*

### Install all dependencies for BE & FE (needed for build)
FROM base AS be-deps
WORKDIR /app/martech100_be
COPY martech100_be/package.json martech100_be/package-lock.json ./
RUN npm ci

FROM base AS fe-deps
WORKDIR /app/martech100_fe
COPY martech100_fe/package.json martech100_fe/package-lock.json ./
RUN npm ci

### Build Backend
FROM base AS be-build
WORKDIR /app/martech100_be
COPY martech100_be/package.json martech100_be/package-lock.json ./
COPY --from=be-deps /app/martech100_be/node_modules ./node_modules
COPY martech100_be/prisma ./prisma
RUN npx prisma generate
COPY martech100_be .
RUN npm run build

### Build Frontend
FROM base AS fe-build
WORKDIR /app/martech100_fe
ARG NEXT_PUBLIC_API_BASE_URL=""
ENV NEXT_PUBLIC_API_BASE_URL=${NEXT_PUBLIC_API_BASE_URL}
COPY martech100_fe/package.json martech100_fe/package-lock.json ./
COPY --from=fe-deps /app/martech100_fe/node_modules ./node_modules
COPY martech100_fe .
RUN npm run build

### Production dependencies only
FROM base AS be-prod-deps
WORKDIR /app/martech100_be
COPY martech100_be/package.json martech100_be/package-lock.json ./
RUN npm ci --omit=dev
COPY martech100_be/prisma ./prisma
RUN npx prisma generate

FROM base AS fe-prod-deps
WORKDIR /app/martech100_fe
COPY martech100_fe/package.json martech100_fe/package-lock.json ./
RUN npm ci --omit=dev

### Final single-process runtime image
FROM base AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3030
ENV HOSTNAME=0.0.0.0

ARG INSTALL_TIKTOK_BROWSER=true
RUN if [ "$INSTALL_TIKTOK_BROWSER" = true ]; then apt-get update \
    && apt-get install -y --no-install-recommends python3 python3-pip python3-venv \
    && rm -rf /var/lib/apt/lists/* \
    && python3 -m venv /opt/tiktok-api; fi
COPY martech100_be/python/requirements-tiktok.txt ./martech100_be/python/requirements-tiktok.txt
RUN if [ "$INSTALL_TIKTOK_BROWSER" = true ]; then /opt/tiktok-api/bin/pip install --no-cache-dir -r ./martech100_be/python/requirements-tiktok.txt \
    && /opt/tiktok-api/bin/python -m playwright install --with-deps chromium; fi
ENV TIKTOK_PUBLIC_COMMENTS_PYTHON=/opt/tiktok-api/bin/python

# Backend runtime files
COPY martech100_be/scripts/deploy-mysql8.cjs ./martech100_be/scripts/deploy-mysql8.cjs
COPY martech100_be/scripts/init-demo.cjs ./martech100_be/scripts/init-demo.cjs
COPY --from=be-prod-deps /app/martech100_be/node_modules ./martech100_be/node_modules
COPY --from=be-build /app/martech100_be/dist ./martech100_be/dist
COPY martech100_be/prisma ./martech100_be/prisma
COPY martech100_be/python ./martech100_be/python
COPY martech100_be/package.json ./martech100_be/package.json

# Frontend runtime files
COPY --from=fe-prod-deps /app/martech100_fe/node_modules ./martech100_fe/node_modules
COPY --from=fe-build /app/martech100_fe/.next ./martech100_fe/.next
COPY --from=fe-build /app/martech100_fe/public ./martech100_fe/public
COPY martech100_fe/package.json martech100_fe/next.config.ts martech100_fe/tsconfig.json ./martech100_fe/

# Unified root entrypoint
COPY package.json server.js server-routing.js ./
COPY tests/smoke-demo.mjs ./tests/smoke-demo.mjs
COPY docker/entrypoint.sh ./docker/entrypoint.sh
RUN sed -i 's/\r$//' ./docker/entrypoint.sh && chmod +x ./docker/entrypoint.sh

EXPOSE 3030
ENTRYPOINT ["./docker/entrypoint.sh"]
