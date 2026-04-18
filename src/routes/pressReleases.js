const express = require("express");
const { body, validationResult } = require("express-validator");
const prisma   = require("../lib/prisma");
const { requireHybridAuth, requireRole } = require("../middleware/hybridAuth");
const { audit, getClientIp } = require("../lib/audit");

const router = express.Router();

const prValidation = [
  body("title").trim().notEmpty().withMessage("Title is required."),
  body("content").trim().notEmpty().withMessage("Content is required."),
  body("imageUrl").optional({ nullable: true }).isURL().withMessage("Invalid image URL."),
  body("published").optional().isBoolean(),
];

// ── GET /api/press-releases ───────────────────────────────────────────────────
// Public — published only
router.get("/", async (req, res) => {
  const page  = Math.max(1, parseInt(req.query.page)  || 1);
  const limit = Math.min(50,  parseInt(req.query.limit) || 10);
  const skip  = (page - 1) * limit;

  try {
    const [items, total] = await Promise.all([
      prisma.pressRelease.findMany({
        where:   { published: true },
        orderBy: { publishedAt: "desc" },
        skip,
        take: limit,
        select: {
          id: true, title: true, imageUrl: true,
          publishedAt: true, createdAt: true,
          author: { select: { email: true } },
        },
      }),
      prisma.pressRelease.count({ where: { published: true } }),
    ]);

    return res.json({
      data: items,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    });
  } catch (err) {
    req.log.error({ err }, "Get press releases error");
    return res.status(500).json({ error: "Server error." });
  }
});

// ── GET /api/press-releases/admin ─────────────────────────────────────────────
// Admin — all including drafts
router.get("/admin", requireHybridAuth, requireRole("admin"), async (req, res) => {
  const page  = Math.max(1, parseInt(req.query.page)  || 1);
  const limit = Math.min(50,  parseInt(req.query.limit) || 20);
  const skip  = (page - 1) * limit;

  try {
    const [items, total] = await Promise.all([
      prisma.pressRelease.findMany({
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
        include: { author: { select: { email: true } } },
      }),
      prisma.pressRelease.count(),
    ]);

    return res.json({
      data: items,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    });
  } catch (err) {
    req.log.error({ err }, "Get admin press releases error");
    return res.status(500).json({ error: "Server error." });
  }
});

// ── GET /api/press-releases/:id ───────────────────────────────────────────────
// Public — published only
router.get("/:id", async (req, res) => {
  try {
    const item = await prisma.pressRelease.findUnique({
      where:   { id: req.params.id },
      include: { author: { select: { email: true } } },
    });

    if (!item || !item.published) {
      return res.status(404).json({ error: "Press release not found." });
    }
    return res.json({ data: item });
  } catch (err) {
    req.log.error({ err }, "Get press release error");
    return res.status(500).json({ error: "Server error." });
  }
});

// ── POST /api/press-releases ──────────────────────────────────────────────────
// Admin only
router.post(
  "/",
  requireHybridAuth,
  requireRole("admin"),
  prValidation,
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(422).json({ errors: errors.array() });
    }

    const { title, content, imageUrl, published } = req.body;

    try {
      const item = await prisma.pressRelease.create({
        data: {
          title,
          content,
          imageUrl:    imageUrl  ?? null,
          published:   published ?? false,
          publishedAt: published ? new Date() : null,
          authorId:    req.user.id,
        },
      });

      await audit({
        userId:       req.user.id,
        userEmail:    req.user.email,
        action:       "create",
        resourceType: "pressRelease",
        resourceId:   item.id,
        ip:           getClientIp(req),
        meta:         { title: item.title, published: item.published },
      });

      req.log.info({ pressReleaseId: item.id, by: req.user.email }, "Press release created");

      return res.status(201).json({ data: item });
    } catch (err) {
      req.log.error({ err }, "Create press release error");
      return res.status(500).json({ error: "Server error." });
    }
  },
);

// ── PUT /api/press-releases/:id ───────────────────────────────────────────────
// Admin only
router.put(
  "/:id",
  requireHybridAuth,
  requireRole("admin"),
  prValidation,
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(422).json({ errors: errors.array() });
    }

    const { title, content, imageUrl, published } = req.body;

    try {
      const existing = await prisma.pressRelease.findUnique({ where: { id: req.params.id } });
      if (!existing) return res.status(404).json({ error: "Press release not found." });

      // Set publishedAt only when first publishing
      const publishedAt =
        published && !existing.published ? new Date() : existing.publishedAt;

      const item = await prisma.pressRelease.update({
        where: { id: req.params.id },
        data:  { title, content, imageUrl: imageUrl ?? null, published: published ?? false, publishedAt },
      });

      const wasPublished = !existing.published && published;

      await audit({
        userId:       req.user.id,
        userEmail:    req.user.email,
        action:       wasPublished ? "publish" : "update",
        resourceType: "pressRelease",
        resourceId:   item.id,
        ip:           getClientIp(req),
        meta:         { title: item.title, published: item.published },
      });

      req.log.info(
        { pressReleaseId: item.id, by: req.user.email, wasPublished },
        "Press release updated",
      );

      return res.json({ data: item });
    } catch (err) {
      req.log.error({ err }, "Update press release error");
      return res.status(500).json({ error: "Server error." });
    }
  },
);

// ── DELETE /api/press-releases/:id ────────────────────────────────────────────
// Admin only
router.delete("/:id", requireHybridAuth, requireRole("admin"), async (req, res) => {
  try {
    const item = await prisma.pressRelease.delete({ where: { id: req.params.id } });

    await audit({
      userId:       req.user.id,
      userEmail:    req.user.email,
      action:       "delete",
      resourceType: "pressRelease",
      resourceId:   item.id,
      ip:           getClientIp(req),
      meta:         { title: item.title },
    });

    req.log.info({ pressReleaseId: item.id, by: req.user.email }, "Press release deleted");

    return res.json({ message: "Press release deleted." });
  } catch (err) {
    if (err.code === "P2025") {
      return res.status(404).json({ error: "Press release not found." });
    }
    req.log.error({ err }, "Delete press release error");
    return res.status(500).json({ error: "Server error." });
  }
});

module.exports = router;
