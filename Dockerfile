# Stage 1: Build frontend + server bundle and prune devDependencies
FROM node:22-slim AS builder
WORKDIR /app

COPY package.json ./
RUN npm install --legacy-peer-deps --no-audit --no-fund

COPY . .
RUN npm run build && npm prune --omit=dev --legacy-peer-deps

# Stage 2: Lean production runtime (~83 MB app footprint)
FROM node:22-slim AS runtime
WORKDIR /app

ENV NODE_ENV=production
ENV BIND_HOST=0.0.0.0
ENV PORT=8080
ENV NODE_OPTIONS="--max-old-space-size=256"

COPY --from=builder /app/package.json ./
COPY --from=builder /app/server.js ./
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules

RUN mkdir -p /app/.data && chown -R node:node /app
USER node

EXPOSE 8080
CMD ["node", "server.js"]
