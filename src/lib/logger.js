const pino = require("pino");

const isDev = process.env.NODE_ENV !== "production";

const logger = pino({
  level: process.env.LOG_LEVEL || (isDev ? "debug" : "info"),

  // Pretty-print in dev; structured JSON in production (for log aggregators)
  ...(isDev && {
    transport: {
      target: "pino-pretty",
      options: {
        colorize: true,
        translateTime: "SYS:HH:MM:ss.l",
        ignore: "pid,hostname",
        messageFormat: "{msg}",
      },
    },
  }),

  // Never log sensitive fields
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      "*.passwordHash",
      "*.password",
      "*.currentPassword",
      "*.newPassword",
    ],
    censor: "[REDACTED]",
  },

  base: { env: process.env.NODE_ENV || "development" },
});

module.exports = logger;
