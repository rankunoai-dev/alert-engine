# Production image for Railway (or any Docker host).
# Railway builds this automatically when it finds a Dockerfile.
FROM node:22-bookworm-slim

# Prisma's query engine needs OpenSSL; CA certificates for HTTPS to Serper/SMTP.
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# Install dependencies first (cached unless package files change).
# The prisma folder is needed because `postinstall` runs `prisma generate`.
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci

# Build. The database is not touched at build time; this URL only satisfies
# Prisma's config. The real one comes from Railway variables at runtime.
COPY . .
RUN DATABASE_URL="file:/tmp/build.db" npm run build

ENV NODE_ENV=production
# Railway sets PORT; 3000 is the fallback for plain `docker run`.
EXPOSE 3000
CMD ["sh", "scripts/start-production.sh"]
