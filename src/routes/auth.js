const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { body, validationResult } = require("express-validator");
const prisma = require("../lib/prisma");
const { requireAuth } = require("../middleware/auth");
const { audit, getClientIp } = require("../lib/audit");

const router = express.Router();

// ── POST /api/auth/login ──────────────────────────────────────────────────────
router.post(
  "/login",
  [
    body("email")
      .isEmail()
      .normalizeEmail()
      .withMessage("Valid email required."),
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

      // Constant-time comparison even on miss to prevent user enumeration
      const dummyHash =
        "$2a$12$invalidhashfortimingreasons000000000000000000000000000";
      const valid = user
        ? await bcrypt.compare(password, user.passwordHash)
        : await bcrypt.compare(password, dummyHash);

      if (!user || !valid) {
        await audit({
          action: "login_failed",
          resourceType: "user",
          userEmail: email,
          ip,
          meta: { reason: !user ? "user_not_found" : "wrong_password" },
        });
        return res.status(401).json({ error: "Invalid email or password." });
      }

      const token = jwt.sign(
        { id: user.id, email: user.email, role: user.role },
        process.env.JWT_SECRET,
        { expiresIn: process.env.JWT_EXPIRES_IN || "7d" },
      );

      await audit({
        userId: user.id,
        userEmail: user.email,
        action: "login",
        resourceType: "user",
        ip,
      });

      req.log.info({ userId: user.id, email: user.email }, "JWT login");

      return res.json({
        token,
        user: { id: user.id, email: user.email, role: user.role },
      });
    } catch (err) {
      req.log.error({ err }, "Login error");
      return res.status(500).json({ error: "Server error." });
    }
  },
);

// ── GET /api/auth/me ──────────────────────────────────────────────────────────
router.get("/me", requireAuth, async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: { id: true, email: true, role: true, createdAt: true },
    });
    if (!user) return res.status(404).json({ error: "User not found." });
    return res.json({ user });
  } catch (err) {
    req.log.error({ err }, "Get current user error");
    return res.status(500).json({ error: "Server error." });
  }
});

// ── POST /api/auth/change-password ───────────────────────────────────────────
router.post(
  "/change-password",
  requireAuth,
  [
    body("currentPassword")
      .notEmpty()
      .withMessage("Current password required."),
    body("newPassword")
      .isLength({ min: 8 })
      .withMessage("New password must be at least 8 characters."),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(422).json({ errors: errors.array() });
    }

    const { currentPassword, newPassword } = req.body;
    const ip = getClientIp(req);

    try {
      const user = await prisma.user.findUnique({ where: { id: req.user.id } });
      const valid = await bcrypt.compare(currentPassword, user.passwordHash);
      if (!valid) {
        await audit({
          userId: req.user.id,
          userEmail: req.user.email,
          action: "change_password_failed",
          resourceType: "user",
          resourceId: req.user.id,
          ip,
        });
        return res
          .status(401)
          .json({ error: "Current password is incorrect." });
      }

      const passwordHash = await bcrypt.hash(newPassword, 12);
      await prisma.user.update({
        where: { id: user.id },
        data: { passwordHash },
      });

      await audit({
        userId: user.id,
        userEmail: user.email,
        action: "change_password",
        resourceType: "user",
        resourceId: user.id,
        ip,
      });

      req.log.info({ userId: user.id }, "Password changed");

      return res.json({ message: "Password updated successfully." });
    } catch (err) {
      req.log.error({ err }, "Change password error");
      return res.status(500).json({ error: "Server error." });
    }
  },
);

module.exports = router;
