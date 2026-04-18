const express = require("express");
const { body, validationResult } = require("express-validator");
const prisma   = require("../lib/prisma");
const { requireHybridAuth, requireRole } = require("../middleware/hybridAuth");
const { audit, getClientIp } = require("../lib/audit");

const router = express.Router();

const VALID_CATEGORIES = ["surgical", "dental", "beauty", "ophthalmic", "single-use"];

const productValidation = [
  body("name").trim().notEmpty().withMessage("Name is required."),
  body("category")
    .trim()
    .isIn(VALID_CATEGORIES)
    .withMessage(`Category must be one of: ${VALID_CATEGORIES.join(", ")}.`),
  body("description").trim().notEmpty().withMessage("Description is required."),
  body("material").trim().notEmpty().withMessage("Material is required."),
  body("imageUrl").optional({ nullable: true }).isURL().withMessage("Invalid image URL."),
  body("active").optional().isBoolean(),
];

// ── GET /api/products ─────────────────────────────────────────────────────────
// Public — ?cat=surgical&search=scissors&page=1&limit=20
router.get("/", async (req, res) => {
  const page   = Math.max(1, parseInt(req.query.page)  || 1);
  const limit  = Math.min(100, parseInt(req.query.limit) || 50);
  const skip   = (page - 1) * limit;
  const cat    = req.query.cat?.trim();
  const search = req.query.search?.trim();

  const where = {
    active: true,
    ...(cat && { category: cat }),
    ...(search && {
      OR: [
        { name:        { contains: search, mode: "insensitive" } },
        { description: { contains: search, mode: "insensitive" } },
        { material:    { contains: search, mode: "insensitive" } },
      ],
    }),
  };

  try {
    const [products, total] = await Promise.all([
      prisma.product.findMany({ where, orderBy: { name: "asc" }, skip, take: limit }),
      prisma.product.count({ where }),
    ]);

    return res.json({
      data: products,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    });
  } catch (err) {
    req.log.error({ err }, "Get products error");
    return res.status(500).json({ error: "Server error." });
  }
});

// ── GET /api/products/:id ─────────────────────────────────────────────────────
// Public
router.get("/:id", async (req, res) => {
  try {
    const product = await prisma.product.findUnique({ where: { id: req.params.id } });
    if (!product || !product.active) {
      return res.status(404).json({ error: "Product not found." });
    }
    return res.json({ data: product });
  } catch (err) {
    req.log.error({ err }, "Get product error");
    return res.status(500).json({ error: "Server error." });
  }
});

// ── POST /api/products ────────────────────────────────────────────────────────
// Admin only
router.post(
  "/",
  requireHybridAuth,
  requireRole("admin"),
  productValidation,
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(422).json({ errors: errors.array() });
    }

    const { name, category, description, material, imageUrl, active } = req.body;

    try {
      const product = await prisma.product.create({
        data: {
          name,
          category,
          description,
          material,
          imageUrl: imageUrl ?? null,
          active:   active   ?? true,
        },
      });

      await audit({
        userId:       req.user.id,
        userEmail:    req.user.email,
        action:       "create",
        resourceType: "product",
        resourceId:   product.id,
        ip:           getClientIp(req),
        meta:         { name: product.name, category: product.category },
      });

      req.log.info({ productId: product.id, by: req.user.email }, "Product created");

      return res.status(201).json({ data: product });
    } catch (err) {
      req.log.error({ err }, "Create product error");
      return res.status(500).json({ error: "Server error." });
    }
  },
);

// ── PUT /api/products/:id ─────────────────────────────────────────────────────
// Admin only
router.put(
  "/:id",
  requireHybridAuth,
  requireRole("admin"),
  productValidation,
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(422).json({ errors: errors.array() });
    }

    const { name, category, description, material, imageUrl, active } = req.body;

    try {
      const product = await prisma.product.update({
        where: { id: req.params.id },
        data:  { name, category, description, material, imageUrl: imageUrl ?? null, active: active ?? true },
      });

      await audit({
        userId:       req.user.id,
        userEmail:    req.user.email,
        action:       "update",
        resourceType: "product",
        resourceId:   product.id,
        ip:           getClientIp(req),
        meta:         { name: product.name, category: product.category, active: product.active },
      });

      req.log.info({ productId: product.id, by: req.user.email }, "Product updated");

      return res.json({ data: product });
    } catch (err) {
      if (err.code === "P2025") {
        return res.status(404).json({ error: "Product not found." });
      }
      req.log.error({ err }, "Update product error");
      return res.status(500).json({ error: "Server error." });
    }
  },
);

// ── DELETE /api/products/:id ──────────────────────────────────────────────────
// Admin only — soft delete (sets active: false)
router.delete("/:id", requireHybridAuth, requireRole("admin"), async (req, res) => {
  try {
    const product = await prisma.product.update({
      where: { id: req.params.id },
      data:  { active: false },
    });

    await audit({
      userId:       req.user.id,
      userEmail:    req.user.email,
      action:       "delete",
      resourceType: "product",
      resourceId:   product.id,
      ip:           getClientIp(req),
      meta:         { name: product.name },
    });

    req.log.info({ productId: product.id, by: req.user.email }, "Product deactivated");

    return res.json({ message: "Product deactivated." });
  } catch (err) {
    if (err.code === "P2025") {
      return res.status(404).json({ error: "Product not found." });
    }
    req.log.error({ err }, "Delete product error");
    return res.status(500).json({ error: "Server error." });
  }
});

module.exports = router;
