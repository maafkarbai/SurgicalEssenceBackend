const prisma = require("./prisma");
const logger = require("./logger");

/**
 * Extracts the real client IP, respecting the X-Forwarded-For header set by
 * reverse proxies (Vercel, nginx, Cloudflare, etc.).
 */
function getClientIp(req) {
  const forwarded = req.headers["x-forwarded-for"];
  if (forwarded) return forwarded.split(",")[0].trim();
  return req.ip || "unknown";
}

/**
 * Writes an immutable audit log entry.
 *
 * IMPORTANT: This function swallows its own errors so that an audit failure
 * never breaks the calling request. Failures are logged at the error level
 * so they are visible in monitoring.
 *
 * @param {object} opts
 * @param {string|null}  opts.userId       - ID of the acting user (null for anonymous)
 * @param {string|null}  opts.userEmail    - Email of the acting user
 * @param {string}       opts.action       - "login" | "login_failed" | "logout" |
 *                                           "create" | "update" | "delete" |
 *                                           "export" | "change_password"
 * @param {string|null}  [opts.resourceType] - "product" | "lead" | "pressRelease" | "user" | "session"
 * @param {string|null}  [opts.resourceId]   - ID of the affected record
 * @param {string|null}  [opts.ip]           - Client IP address
 * @param {object|null}  [opts.meta]         - Any additional context (keep lean)
 */
async function audit({ userId, userEmail, action, resourceType, resourceId, ip, meta } = {}) {
  try {
    await prisma.auditLog.create({
      data: {
        userId:       userId       ?? null,
        userEmail:    userEmail    ?? null,
        action,
        resourceType: resourceType ?? null,
        resourceId:   resourceId   ?? null,
        ip:           ip           ?? null,
        meta:         meta         ?? undefined,
      },
    });
  } catch (err) {
    // Never let audit failures propagate — just record them
    logger.error({ err, action, userId }, "Failed to write audit log entry");
  }
}

module.exports = { audit, getClientIp };
