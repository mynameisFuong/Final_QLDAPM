### Base image with the pinned Node.js version
FROM node:22.22.2-bookworm-slim AS base
WORKDIR /app

### Install all dependencies (needed to build)
FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci

### Build the application
FROM base AS build
COPY package.json package-lock.json ./
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

### Final runtime image (uses the Next.js standalone output)
FROM base AS runtime
ENV NODE_ENV=production
ENV PORT=3030
ENV HOSTNAME=0.0.0.0
COPY --from=build /app/public ./public
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static

EXPOSE 3030
CMD ["node", "server.js"]
