const { randomUUID } = require("crypto");

/**
 * Attaches a unique request ID to every request.
 * Respects an existing X-Request-ID header (useful for tracing across services).
 * Echoes the ID back in the response header so clients/logs can correlate.
 */
function requestId(req, res, next) {
  req.id = req.headers["x-request-id"] || randomUUID();
  res.setHeader("X-Request-ID", req.id);
  next();
}

module.exports = requestId;
