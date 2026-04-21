require("dotenv").config();

const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const session = require("express-session");

const logger = require("./lib/logger");
const prisma = require("./lib/prisma");
const { getSessionStore } = require("./lib/sessionStore");
const requestId = require("./middleware/requestId");
const requestLogger = require("./middleware/requestLogger");
const { apiLimiter, authLimiter } = require("./middleware/rateLimit");

const authRouter = require("./routes/auth");
const sessionRouter = require("./routes/session");
const contactRouter = require("./routes/contact");
const leadsRouter = require("./routes/leads");
const productsRouter = require("./routes/products");
const pressReleasesRouter = require("./routes/pressReleases");
const adminRouter = require("./routes/admin");
const uploadRouter = require("./routes/upload");
const categoriesRouter = require("./routes/categories");

// ── Validate required environment variables ───────────────────────────────────
const REQUIRED_ENV = ["DATABASE_URL", "JWT_SECRET"];
const missing = REQUIRED_ENV.filter((k) => !process.env[k]);
if (missing.length) {
  logger.fatal(
    { missing },
    "Missing required environment variables — cannot start.",
  );
  process.exit(1);
}

const isProd = process.env.NODE_ENV === "production";

const app = express();

// ── Trust proxy (Vercel / nginx sit in front) ─────────────────────────────────
// Required for: correct req.ip, secure cookies, X-Forwarded-For
app.set("trust proxy", 1);

// ── Request ID (must come first — logger and routes use req.id) ───────────────
app.use(requestId);

// ── HTTP access logging ───────────────────────────────────────────────────────
app.use(requestLogger);

// ── Security headers ──────────────────────────────────────────────────────────
app.use(helmet());

// ── CORS ──────────────────────────────────────────────────────────────────────
// Supports multiple origins via comma-separated FRONTEND_URL env var
const allowedOrigins = (process.env.FRONTEND_URL || "http://localhost:3000")
  .split(",")
  .map((s) => s.trim());

app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
      logger.warn({ origin }, "CORS blocked request from unlisted origin");
      cb(new Error(`CORS: origin ${origin} not allowed`));
    },
    credentials: true, // required for session cookies cross-origin
  }),
);

// ── Body parsing ──────────────────────────────────────────────────────────────
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: false }));

// ── Session middleware ────────────────────────────────────────────────────────
// Sessions are stored in PostgreSQL so they survive restarts and serverless
// cold-starts. Cookie is httpOnly + sameSite to mitigate CSRF.
app.use(
  session({
    store: getSessionStore(),
    secret: process.env.SESSION_SECRET || process.env.JWT_SECRET,
    name: "se.sid", // custom name hides Express default
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: isProd, // HTTPS only in production
      sameSite: isProd ? "none" : "lax", // "none" allows cross-origin cookies on HTTPS
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    },
  }),
);

// ── Global rate limit ─────────────────────────────────────────────────────────
app.use("/api", apiLimiter);

// ── Health check ──────────────────────────────────────────────────────────────
app.get("/api/health", async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return res.json({
      status: "ok",
      db: "connected",
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    req.log.error({ err }, "Health check DB ping failed");
    return res.status(503).json({
      status: "degraded",
      db: "unreachable",
      timestamp: new Date().toISOString(),
    });
  }
});

// ── Routes ────────────────────────────────────────────────────────────────────
app.use("/api/auth", authLimiter, authRouter); // JWT auth
app.use("/api/session", authLimiter, sessionRouter); // Session auth
app.use("/api/contact", contactRouter); // Public inquiry form
app.use("/api/leads", leadsRouter); // Admin — lead management
app.use("/api/products", productsRouter); // GET public / mutations admin
app.use("/api/press-releases", pressReleasesRouter); // GET public / mutations admin
app.use("/api/admin", adminRouter); // Admin — stats + audit logs
app.use("/api/upload", uploadRouter);       // Admin — Cloudinary file uploads
app.use("/api/categories", categoriesRouter); // GET public / mutations admin

// ── 404 handler ───────────────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({ error: `Route ${req.method} ${req.path} not found.` });
});

// ── Global error handler ──────────────────────────────────────────────────────
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.message?.startsWith("CORS:")) {
    return res.status(403).json({ error: err.message });
  }

  req.log.error({ err, reqId: req.id }, "Unhandled error");
  return res.status(500).json({ error: "Internal server error." });
});

// ── Graceful shutdown ─────────────────────────────────────────────────────────
async function shutdown(signal) {
  logger.info({ signal }, "Received shutdown signal — closing connections…");
  await prisma.$disconnect();
  logger.info("Goodbye.");
  process.exit(0);
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

// ── Start server (Vercel imports `app` directly — skips this block) ───────────
if (!isProd || !process.env.VERCEL) {
  const PORT = process.env.PORT || 4000;
  app.listen(PORT, () => {
    logger.info({ port: PORT }, `API running → http://localhost:${PORT}`);
  });
}

module.exports = app;
