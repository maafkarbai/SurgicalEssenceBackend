const express  = require("express");
const bcrypt   = require("bcryptjs");
const { body, validationResult } = require("express-validator");
const prisma   = require("../lib/prisma");
const { audit, getClientIp } = require("../lib/audit");
const { requireHybridAuth } = require("../middleware/hybridAuth");

const router = express.Router();

// ── POST /api/session/login ───────────────────────────────────────────────────
// Creates a server-side session. Used by the browser-based admin dashboard.
router.post(
  "/login",
  [
    body("email").isEmail().normalizeEmail().withMessage("Valid email required."),
    body("password").notEmpty().withMessage("Password required."),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(422).json({ errors: errors.array() });
    }

    const { email, password } = req.body;
    const ip = getClientIp(req);

    try {
      const user = await prisma.user.findUnique({ where: { email } });

      // Constant-time compare even on user-not-found to prevent user enumeration
      const dummyHash = "$2a$12$invalidhashfortimingreasons000000000000000000000000000";
      const valid = user
        ? await bcrypt.compare(password, user.passwordHash)
        : await bcrypt.compare(password, dummyHash);

      if (!user || !valid) {
        // Audit failed attempt — helps detect brute-force in the log viewer
        await audit({
          action:       "login_failed",
          resourceType: "session",
          userEmail:    email,
          ip,
          meta:         { reason: !user ? "user_not_found" : "wrong_password" },
        });

        return res.status(401).json({ error: "Invalid email or password." });
      }

      // ── Session fixation prevention ──────────────────────────────────────
      // Regenerate session ID after successful login so a pre-auth session ID
      // (which an attacker might have observed) cannot be reused.
      await new Promise((resolve, reject) => {
        req.session.regenerate((err) => (err ? reject(err) : resolve()));
      });

      // Store only what we need — never store the password hash
      req.session.userId    = user.id;
      req.session.userEmail = user.email;
      req.session.userRole  = user.role;

      await audit({
        userId:       user.id,
        userEmail:    user.email,
        action:       "login",
        resourceType: "session",
        ip,
      });

      req.log.info({ userId: user.id, email: user.email }, "Session login");

      return res.json({
        user: { id: user.id, email: user.email, role: user.role },
      });
    } catch (err) {
      req.log.error({ err }, "Session login error");
      return res.status(500).json({ error: "Server error." });
    }
  },
);

// ── DELETE /api/session/logout ────────────────────────────────────────────────
router.delete("/logout", requireHybridAuth, async (req, res) => {
  const { id: userId, email: userEmail } = req.user;
  const ip = getClientIp(req);

  await new Promise((resolve, reject) => {
    req.session.destroy((err) => (err ? reject(err) : resolve()));
  });

  res.clearCookie("se.sid");

  await audit({ userId, userEmail, action: "logout", resourceType: "session", ip });

  req.log.info({ userId }, "Session logout");

  return res.json({ message: "Logged out successfully." });
});

// ── GET /api/session/me ───────────────────────────────────────────────────────
// Returns the currently authenticated user (session or JWT).
router.get("/me", requireHybridAuth, async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where:  { id: req.user.id },
      select: { id: true, email: true, role: true, createdAt: true },
    });
    if (!user) return res.status(404).json({ error: "User not found." });
    return res.json({ user, authMethod: req.authMethod });
  } catch (err) {
    req.log.error({ err }, "Session me error");
    return res.status(500).json({ error: "Server error." });
  }
});

module.exports = router;
