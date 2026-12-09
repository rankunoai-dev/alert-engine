import { PrismaClient } from "@prisma/client";

/**
 * Prisma client singleton. Kept on globalThis so Next.js hot reload and the
 * separately bundled instrumentation hook share one connection pool.
 */
const globalForPrisma = globalThis as unknown as { __alertPrisma?: PrismaClient };

export const db: PrismaClient = globalForPrisma.__alertPrisma ?? new PrismaClient();

globalForPrisma.__alertPrisma = db;
