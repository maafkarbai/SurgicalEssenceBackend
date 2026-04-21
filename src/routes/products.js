const express = require("express");
const { body, validationResult } = require("express-validator");
const prisma   = require("../lib/prisma");
const { requireHybridAuth, requireRole } = require("../middleware/hybridAuth");
const { audit, getClientIp } = require("../lib/audit");

const router = express.Router();

// ── Shared validation for create/update ──────────────────────────────────────
const productValidation = [
  body("name").trim().notEmpty().withMessage("Name is required."),
  body("sku").trim().notEmpty().withMessage("SKU is required."),
  body("description").optional({ nullable: true }).isString(),
  body("material").optional({ nullable: true }).isString(),
  body("usage").optional({ nullable: true }).isString(),
  body("sterilization").optional({ nullable: true }).isString(),
  body("certifications").optional().isArray(),
  body("imageUrls").optional().isArray(),
  body("imageUrls.*").optional().isURL().withMessage("Each imageUrl must be a valid URL."),
  body("pdfUrl").optional({ nullable: true }).isURL().withMessage("Invalid PDF URL."),
  body("categoryId").optional({ nullable: true }).isString(),
  body("subcategoryId").optional({ nullable: true }).isString(),
  body("active").optional().isBoolean(),
  body("featured").optional().isBoolean(),
];

// ── GET /api/products ─────────────────────────────────────────────────────────
// Public — ?cat=slug&subcat=slug&search=term&featured=true&page=1&limit=20
router.get("/", async (req, res) => {
  const page   = Math.max(1, parseInt(req.query.page)  || 1);
  const limit  = Math.min(100, parseInt(req.query.limit) || 50);
  const skip   = (page - 1) * limit;
  const search = req.query.search?.trim();

  const where = {
    active: true,
    ...(req.query.cat    && { category:    { slug: req.query.cat.trim()    } }),
    ...(req.query.subcat && { subcategory: { slug: req.query.subcat.trim() } }),
    ...(req.query.featured === "true" && { featured: true }),
    ...(search && {
      OR: [
        { name:        { contains: search, mode: "insensitive" } },
        { sku:         { contains: search, mode: "insensitive" } },
        { description: { contains: search, mode: "insensitive" } },
        { material:    { contains: search, mode: "insensitive" } },
      ],
    }),
  };

  try {
    const [products, total] = await Promise.all([
      prisma.product.findMany({
        where,
        orderBy: [{ featured: "desc" }, { name: "asc" }],
        skip,
        take: limit,
        include: {
          category:    { select: { id: true, name: true, slug: true } },
          subcategory: { select: { id: true, name: true, slug: true } },
        },
      }),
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

// ── GET /api/products/:idOrSlug ───────────────────────────────────────────────
// Public — accepts either cuid or slug
router.get("/:idOrSlug", async (req, res) => {
  const { idOrSlug } = req.params;
  try {
    const product = await prisma.product.findFirst({
      where: {
        active: true,
        OR: [{ id: idOrSlug }, { slug: idOrSlug }],
      },
      include: {
        category:    { select: { id: true, name: true, slug: true } },
        subcategory: { select: { id: true, name: true, slug: true } },
        variants:    { where: { active: true }, orderBy: { createdAt: "asc" } },
      },
    });

    if (!product) return res.status(404).json({ error: "Product not found." });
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

    const {
      name, sku, description, material, usage, sterilization,
      certifications, imageUrls, pdfUrl, categoryId, subcategoryId,
      active, featured,
    } = req.body;

    const slug = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

    try {
      const product = await prisma.product.create({
        data: {
          name:           name.trim(),
          sku:            sku.trim().toUpperCase(),
          slug,
          description:    description?.trim()    || null,
          material:       material?.trim()        || null,
          usage:          usage?.trim()           || null,
          sterilization:  sterilization?.trim()   || null,
          certifications: Array.isArray(certifications) ? certifications : [],
          imageUrls:      Array.isArray(imageUrls)      ? imageUrls      : [],
          pdfUrl:         pdfUrl?.trim()          || null,
          categoryId:     categoryId              || null,
          subcategoryId:  subcategoryId           || null,
          active:         active  !== false,
          featured:       featured === true,
        },
        include: {
          category:    { select: { name: true, slug: true } },
          subcategory: { select: { name: true, slug: true } },
        },
      });

      await audit({
        userId:       req.user.id,
        userEmail:    req.user.email,
        action:       "create",
        resourceType: "product",
        resourceId:   product.id,
        ip:           getClientIp(req),
        meta:         { name: product.name, sku: product.sku },
      });

      req.log.info({ productId: product.id, by: req.user.email }, "Product created");
      return res.status(201).json({ data: product });
    } catch (err) {
      if (err.code === "P2002") {
        return res.status(409).json({ error: "A product with that SKU or name already exists." });
      }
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

    const {
      name, sku, description, material, usage, sterilization,
      certifications, imageUrls, pdfUrl, categoryId, subcategoryId,
      active, featured,
    } = req.body;

    const data = {};
    if (name          !== undefined) { data.name = name.trim(); data.slug = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, ""); }
    if (sku           !== undefined)   data.sku           = sku.trim().toUpperCase();
    if (description   !== undefined)   data.description   = description?.trim()   || null;
    if (material      !== undefined)   data.material      = material?.trim()       || null;
    if (usage         !== undefined)   data.usage         = usage?.trim()          || null;
    if (sterilization !== undefined)   data.sterilization = sterilization?.trim()  || null;
    if (certifications !== undefined)  data.certifications = Array.isArray(certifications) ? certifications : [];
    if (imageUrls     !== undefined)   data.imageUrls     = Array.isArray(imageUrls)       ? imageUrls      : [];
    if (pdfUrl        !== undefined)   data.pdfUrl        = pdfUrl?.trim()         || null;
    if (categoryId    !== undefined)   data.categoryId    = categoryId             || null;
    if (subcategoryId !== undefined)   data.subcategoryId = subcategoryId          || null;
    if (active        !== undefined)   data.active        = Boolean(active);
    if (featured      !== undefined)   data.featured      = Boolean(featured);

    try {
      const product = await prisma.product.update({
        where: { id: req.params.id },
        data,
        include: {
          category:    { select: { name: true, slug: true } },
          subcategory: { select: { name: true, slug: true } },
        },
      });

      await audit({
        userId:       req.user.id,
        userEmail:    req.user.email,
        action:       "update",
        resourceType: "product",
        resourceId:   product.id,
        ip:           getClientIp(req),
        meta:         { name: product.name, sku: product.sku, active: product.active },
      });

      req.log.info({ productId: product.id, by: req.user.email }, "Product updated");
      return res.json({ data: product });
    } catch (err) {
      if (err.code === "P2025") return res.status(404).json({ error: "Product not found." });
      if (err.code === "P2002") return res.status(409).json({ error: "SKU or slug already in use." });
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
    if (err.code === "P2025") return res.status(404).json({ error: "Product not found." });
    req.log.error({ err }, "Delete product error");
    return res.status(500).json({ error: "Server error." });
  }
});

module.exports = router;
