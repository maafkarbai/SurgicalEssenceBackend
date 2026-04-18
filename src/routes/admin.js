const express = require("express");
const prisma   = require("../lib/prisma");
const { requireHybridAuth, requireRole } = require("../middleware/hybridAuth");

const router = express.Router();

// All admin routes — accept JWT or session cookie
router.use(requireHybridAuth, requireRole("admin"));

// ── GET /api/admin/stats ──────────────────────────────────────────────────────
router.get("/stats", async (req, res) => {
  try {
    const [
      totalLeads,
      newLeadsToday,
      totalProducts,
      activeProducts,
      publishedPress,
      draftPress,
      recentLeads,
    ] = await Promise.all([
      prisma.lead.count(),

      prisma.lead.count({
        where: { createdAt: { gte: new Date(new Date().setHours(0, 0, 0, 0)) } },
      }),

      prisma.product.count(),
      prisma.product.count({ where: { active: true } }),

      prisma.pressRelease.count({ where: { published: true } }),
      prisma.pressRelease.count({ where: { published: false } }),

      prisma.lead.findMany({
        orderBy: { createdAt: "desc" },
        take: 5,
        select: {
          id: true, name: true, email: true,
          company: true, country: true, category: true, createdAt: true,
        },
      }),
    ]);

    return res.json({
      data: {
        leads:         { total: totalLeads, today: newLeadsToday, recent: recentLeads },
        products:      { total: totalProducts, active: activeProducts, inactive: totalProducts - activeProducts },
        pressReleases: { published: publishedPress, drafts: draftPress },
      },
    });
  } catch (err) {
    req.log.error({ err }, "Admin stats fetch failed");
    return res.status(500).json({ error: "Server error." });
  }
});

// ── GET /api/admin/audit-logs ─────────────────────────────────────────────────
// Paginated, filterable audit trail.
// Query params: ?page=1&limit=20&action=login&resourceType=product&userId=xxx
router.get("/audit-logs", async (req, res) => {
  const page   = Math.max(1, parseInt(req.query.page)   || 1);
  const limit  = Math.min(100, parseInt(req.query.limit) || 20);
  const skip   = (page - 1) * limit;

  const action       = req.query.action?.trim()       || undefined;
  const resourceType = req.query.resourceType?.trim() || undefined;
  const userId       = req.query.userId?.trim()       || undefined;

  const where = {
    ...(action       && { action }),
    ...(resourceType && { resourceType }),
    ...(userId       && { userId }),
  };

  try {
    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
        select: {
          id: true, action: true, resourceType: true, resourceId: true,
          userEmail: true, ip: true, meta: true, createdAt: true,
        },
      }),
      prisma.auditLog.count({ where }),
    ]);

    return res.json({
      data: logs,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    });
  } catch (err) {
    req.log.error({ err }, "Get audit logs error");
    return res.status(500).json({ error: "Server error." });
  }
});

module.exports = router;
