const rateLimit = require("express-rate-limit");

/** General API rate limit — 100 requests per 15 minutes per IP */
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests. Please try again later." },
});

/** Strict limit for auth endpoints — 10 attempts per 15 minutes per IP */
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many login attempts. Please wait before trying again." },
  skipSuccessfulRequests: true,
});

/** Contact / inquiry form — 5 submissions per hour per IP (spam protection) */
const contactLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many inquiries submitted. Please wait before trying again." },
});

module.exports = { apiLimiter, authLimiter, contactLimiter };
