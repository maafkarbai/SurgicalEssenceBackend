/**
 * Seed script — creates the initial admin user.
 *
 * Usage:
 *   bun run db:seed
 *
 * Override credentials via env vars before running:
 *   ADMIN_EMAIL=you@example.com ADMIN_PASSWORD=Secret123! bun run db:seed
 */
require("dotenv").config();

const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");

const prisma = new PrismaClient();

async function main() {
  const email    = process.env.ADMIN_EMAIL    || "admin@surgicalessence.com";
  const password = process.env.ADMIN_PASSWORD || "ChangeMe123!";

  if (password === "ChangeMe123!") {
    console.warn(
      "\nWARNING: Using default admin password.\n" +
      "Set ADMIN_PASSWORD in your .env before going to production.\n"
    );
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    console.log(`Admin user already exists: ${email} (skipping)`);
    return;
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const user = await prisma.user.create({
    data: { email, passwordHash, role: "admin" },
    select: { id: true, email: true, role: true },
  });

  console.log("Admin user created:", user);
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
