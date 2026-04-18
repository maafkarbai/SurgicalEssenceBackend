const pg             = require("pg");
const session        = require("express-session");
const ConnectPgSimple = require("connect-pg-simple");

let _store = null;

/**
 * Returns a singleton PostgreSQL-backed session store.
 *
 * Uses DIRECT_URL (bypasses pgbouncer) when available, since session queries
 * need a stable connection rather than the pooler.
 *
 * The "sessions" table is created automatically on first use if missing.
 */
function getSessionStore() {
  if (_store) return _store;

  const pool = new pg.Pool({
    connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL,
    max: 2,          // keep pool small — this is for sessions only, not main queries
    idleTimeoutMillis: 30_000,
  });

  pool.on("error", (err) => {
    // Don't crash the process on idle client errors
    const { default: logger } = { default: require("./logger") };
    logger.error({ err }, "Session store pool error");
  });

  const PgStore = ConnectPgSimple(session);

  _store = new PgStore({
    pool,
    createTableIfMissing: true,
    tableName: "sessions",
    ttl: 7 * 24 * 60 * 60,   // 7 days in seconds — matches cookie maxAge
    pruneSessionInterval: 60, // prune expired sessions every 60 seconds
  });

  return _store;
}

module.exports = { getSessionStore };
