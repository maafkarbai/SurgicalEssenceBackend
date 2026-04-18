const jwt = require("jsonwebtoken");

/**
 * Hybrid authentication middleware.
 *
 * Accepts either:
 *   A) A JWT Bearer token in the Authorization header  → for API clients / mobile
 *   B) A valid session cookie                          → for the browser admin dashboard
 *
 * Resolution order:
 *   1. If an Authorization header is present, treat it as JWT — no session fallback.
 *      This prevents a compromised JWT from accidentally falling through to a valid session.
 *   2. If no Authorization header, check for an active session.
 *
 * On success: sets req.user = { id, email, role } and req.authMethod = "jwt" | "session".
 */
function requireHybridAuth(req, res, next) {
  // ── 1. JWT Bearer token ───────────────────────────────────────────────────
  const header = req.headers.authorization;
  if (header?.startsWith("Bearer ")) {
    const token = header.slice(7);
    try {
      req.user       = jwt.verify(token, process.env.JWT_SECRET);
      req.authMethod = "jwt";
      return next();
    } catch (err) {
      const message =
        err.name === "TokenExpiredError"
          ? "Session expired. Please log in again."
          : "Invalid token.";
      return res.status(401).json({ error: message });
    }
  }

  // ── 2. Session cookie ─────────────────────────────────────────────────────
  if (req.session?.userId) {
    req.user = {
      id:    req.session.userId,
      email: req.session.userEmail,
      role:  req.session.userRole,
    };
    req.authMethod = "session";
    return next();
  }

  return res.status(401).json({ error: "Authentication required." });
}

/**
 * Role guard — use after requireHybridAuth (or requireAuth).
 * Identical logic to the one in auth.js; exported here for convenience.
 */
function requireRole(role = "admin") {
  return (req, res, next) => {
    if (req.user?.role !== role) {
      return res.status(403).json({ error: "Insufficient permissions." });
    }
    next();
  };
}

module.exports = { requireHybridAuth, requireRole };
