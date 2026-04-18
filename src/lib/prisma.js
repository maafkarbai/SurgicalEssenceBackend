const { PrismaClient } = require("@prisma/client");
const logger = require("./logger");

const isDev = process.env.NODE_ENV !== "production";

const globalForPrisma = globalThis;

const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: [
      { emit: "event", level: "error" },
      { emit: "event", level: "warn" },
      ...(isDev ? [{ emit: "event", level: "query" }] : []),
    ],
  });

// Route Prisma events through the structured logger
prisma.$on("error", (e) =>
  logger.error({ source: "prisma", target: e.target }, e.message)
);
prisma.$on("warn", (e) =>
  logger.warn({ source: "prisma", target: e.target }, e.message)
);
if (isDev) {
  prisma.$on("query", (e) =>
    logger.debug(
      { source: "prisma", duration: `${e.duration}ms`, query: e.query },
      "DB query"
    )
  );
}

if (!isDev) globalForPrisma.prisma = prisma;

module.exports = prisma;
