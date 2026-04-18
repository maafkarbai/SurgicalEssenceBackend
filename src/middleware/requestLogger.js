const pinoHttp = require("pino-http");
const logger = require("../lib/logger");

/**
 * HTTP access logger.
 * Logs every request/response with method, URL, status, duration, and request ID.
 * Level is adjusted by status code: 5xx → error, 4xx → warn, rest → info.
 */
module.exports = pinoHttp({
  logger,

  // Reuse the request ID we already attached
  genReqId: (req) => req.id,

  // Adjust log level by response status
  customLogLevel: (_req, res, err) => {
    if (err || res.statusCode >= 500) return "error";
    if (res.statusCode >= 400) return "warn";
    return "info";
  },

  // Keep request/response serialization lean
  serializers: {
    req: (req) => ({
      id:     req.id,
      method: req.method,
      url:    req.url,
      ip:     req.remoteAddress,
    }),
    res: (res) => ({ statusCode: res.statusCode }),
  },

  // Skip noisy health-check pings in production
  autoLogging: {
    ignore: (req) =>
      process.env.NODE_ENV === "production" && req.url === "/api/health",
  },
});
