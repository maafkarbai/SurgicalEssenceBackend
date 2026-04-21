const express = require("express");
const { body, validationResult } = require("express-validator");
const prisma   = require("../lib/prisma");
const { requireHybridAuth, requireRole } = require("../middleware/hybridAuth");
const { audit, getClientIp } = require("../lib/audit");

const router = express.Router();

// ── GET /api/categories ───────────────────────────────────────────────────────
// Public — full tree with subcategories and product counts
router.get("/", async (req, res) => {
  try {
    const categories = await prisma.category.findMany({
      where: { active: true },
      orderBy: { sortOrder: "asc" },
      include: {
        _count:        { select: { products: { where: { active: true } } } },
        subcategories: {
          where:   { active: true },
          orderBy: { sortOrder: "asc" },
          select:  { id: true, name: true, slug: true },
        },
      },
    });
    return res.json({ categories });
  } catch (err) {
    req.log.error({ err }, "Get categories error");
    return res.status(500).json({ error: "Server error." });
  }
});

// ── POST /api/categories ──────────────────────────────────────────────────────
// Admin only
router.post(
  "/",
  requireHybridAuth,
  requireRole("admin"),
  [
    body("name").trim().notEmpty().withMessage("Name is required."),
    body("slug").trim().notEmpty().matches(/^[a-z0-9-]+$/).withMessage("Slug must be lowercase letters, numbers, and hyphens only."),
    body("description").optional({ nullable: true }).isString(),
    body("imageUrl").optional({ nullable: true }).isURL().withMessage("Invalid image URL."),
    body("sortOrder").optional().isInt(),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(422).json({ errors: errors.array() });

    const { name, slug, description, imageUrl, sortOrder } = req.body;

    try {
      const category = await prisma.category.create({
        data: { name: name.trim(), slug: slug.trim(), description: description?.trim() || null, imageUrl: imageUrl || null, sortOrder: sortOrder ?? 0 },
      });
      await audit({ userId: req.user.id, userEmail: req.user.email, action: "create", resourceType: "category", resourceId: category.id, ip: getClientIp(req), meta: { name } });
      return res.status(201).json({ category });
    } catch (err) {
      if (err.code === "P2002") return res.status(409).json({ error: "A category with that slug already exists." });
      req.log.error({ err }, "Create category error");
      return res.status(500).json({ error: "Server error." });
    }
  },
);

// ── PUT /api/categories/:id ───────────────────────────────────────────────────
router.put(
  "/:id",
  requireHybridAuth,
  requireRole("admin"),
  [
    body("name").optional().trim().notEmpty(),
    body("slug").optional().trim().matches(/^[a-z0-9-]+$/),
    body("sortOrder").optional().isInt(),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(422).json({ errors: errors.array() });

    const { name, slug, description, imageUrl, sortOrder, active } = req.body;
    const data = {};
    if (name        !== undefined) data.name        = name.trim();
    if (slug        !== undefined) data.slug        = slug.trim();
    if (description !== undefined) data.description = description?.trim() || null;
    if (imageUrl    !== undefined) data.imageUrl    = imageUrl || null;
    if (sortOrder   !== undefined) data.sortOrder   = sortOrder;
    if (active      !== undefined) data.active      = Boolean(active);

    try {
      const category = await prisma.category.update({ where: { id: req.params.id }, data });
      await audit({ userId: req.user.id, userEmail: req.user.email, action: "update", resourceType: "category", resourceId: category.id, ip: getClientIp(req), meta: { name: category.name } });
      return res.json({ category });
    } catch (err) {
      if (err.code === "P2025") return res.status(404).json({ error: "Category not found." });
      if (err.code === "P2002") return res.status(409).json({ error: "Slug already in use." });
      req.log.error({ err }, "Update category error");
      return res.status(500).json({ error: "Server error." });
    }
  },
);

// ── DELETE /api/categories/:id ────────────────────────────────────────────────
router.delete("/:id", requireHybridAuth, requireRole("admin"), async (req, res) => {
  try {
    const category = await prisma.category.update({ where: { id: req.params.id }, data: { active: false } });
    await audit({ userId: req.user.id, userEmail: req.user.email, action: "delete", resourceType: "category", resourceId: category.id, ip: getClientIp(req), meta: { name: category.name } });
    return res.json({ success: true });
  } catch (err) {
    if (err.code === "P2025") return res.status(404).json({ error: "Category not found." });
    req.log.error({ err }, "Delete category error");
    return res.status(500).json({ error: "Server error." });
  }
});

// ── Subcategory routes ────────────────────────────────────────────────────────

// POST /api/categories/:categoryId/subcategories
router.post(
  "/:categoryId/subcategories",
  requireHybridAuth,
  requireRole("admin"),
  [
    body("name").trim().notEmpty().withMessage("Name is required."),
    body("slug").trim().notEmpty().matches(/^[a-z0-9-]+$/).withMessage("Slug must be lowercase letters, numbers, and hyphens only."),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(422).json({ errors: errors.array() });

    const { name, slug, description, imageUrl, sortOrder } = req.body;
    try {
      const sub = await prisma.subcategory.create({
        data: {
          name: name.trim(), slug: slug.trim(),
          description: description?.trim() || null,
          imageUrl: imageUrl || null,
          sortOrder: sortOrder ?? 0,
          categoryId: req.params.categoryId,
        },
      });
      await audit({ userId: req.user.id, userEmail: req.user.email, action: "create", resourceType: "subcategory", resourceId: sub.id, ip: getClientIp(req), meta: { name, categoryId: req.params.categoryId } });
      return res.status(201).json({ subcategory: sub });
    } catch (err) {
      if (err.code === "P2002") return res.status(409).json({ error: "A subcategory with that slug already exists." });
      if (err.code === "P2025") return res.status(404).json({ error: "Category not found." });
      req.log.error({ err }, "Create subcategory error");
      return res.status(500).json({ error: "Server error." });
    }
  },
);

// PUT /api/categories/:categoryId/subcategories/:id
router.put("/:categoryId/subcategories/:id", requireHybridAuth, requireRole("admin"), async (req, res) => {
  const { name, slug, description, imageUrl, sortOrder, active } = req.body;
  const data = {};
  if (name        !== undefined) data.name        = name.trim();
  if (slug        !== undefined) data.slug        = slug.trim();
  if (description !== undefined) data.description = description?.trim() || null;
  if (imageUrl    !== undefined) data.imageUrl    = imageUrl || null;
  if (sortOrder   !== undefined) data.sortOrder   = sortOrder;
  if (active      !== undefined) data.active      = Boolean(active);

  try {
    const sub = await prisma.subcategory.update({ where: { id: req.params.id }, data });
    await audit({ userId: req.user.id, userEmail: req.user.email, action: "update", resourceType: "subcategory", resourceId: sub.id, ip: getClientIp(req), meta: { name: sub.name } });
    return res.json({ subcategory: sub });
  } catch (err) {
    if (err.code === "P2025") return res.status(404).json({ error: "Subcategory not found." });
    if (err.code === "P2002") return res.status(409).json({ error: "Slug already in use." });
    req.log.error({ err }, "Update subcategory error");
    return res.status(500).json({ error: "Server error." });
  }
});

// DELETE /api/categories/:categoryId/subcategories/:id
router.delete("/:categoryId/subcategories/:id", requireHybridAuth, requireRole("admin"), async (req, res) => {
  try {
    const sub = await prisma.subcategory.update({ where: { id: req.params.id }, data: { active: false } });
    await audit({ userId: req.user.id, userEmail: req.user.email, action: "delete", resourceType: "subcategory", resourceId: sub.id, ip: getClientIp(req), meta: { name: sub.name } });
    return res.json({ success: true });
  } catch (err) {
    if (err.code === "P2025") return res.status(404).json({ error: "Subcategory not found." });
    req.log.error({ err }, "Delete subcategory error");
    return res.status(500).json({ error: "Server error." });
  }
});

module.exports = router;
