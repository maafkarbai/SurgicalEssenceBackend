const express = require("express");
const { body, validationResult } = require("express-validator");
const prisma   = require("../lib/prisma");
const { requireHybridAuth, requireRole } = require("../middleware/hybridAuth");
const { audit, getClientIp } = require("../lib/audit");

const router = express.Router();

// All lead routes require admin — accepts JWT or session cookie
router.use(requireHybridAuth, requireRole("admin"));

// ── GET /api/leads ────────────────────────────────────────────────────────────
// Query params: ?page=1&limit=20&search=term&country=UK&category=Dental
router.get("/", async (req, res) => {
  const page     = Math.max(1, parseInt(req.query.page)   || 1);
  const limit    = Math.min(100, parseInt(req.query.limit) || 20);
  const skip     = (page - 1) * limit;
  const search   = req.query.search?.trim();
  const country  = req.query.country?.trim();
  const category = req.query.category?.trim();

  const where = {
    ...(search && {
      OR: [
        { name:    { contains: search, mode: "insensitive" } },
        { email:   { contains: search, mode: "insensitive" } },
        { company: { contains: search, mode: "insensitive" } },
      ],
    }),
    ...(country  && { country }),
    ...(category && { category }),
  };

  try {
    const [leads, total] = await Promise.all([
      prisma.lead.findMany({ where, orderBy: { createdAt: "desc" }, skip, take: limit }),
      prisma.lead.count({ where }),
    ]);

    return res.json({
      data: leads,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    });
  } catch (err) {
    req.log.error({ err }, "Get leads error");
    return res.status(500).json({ error: "Server error." });
  }
});

// ── GET /api/leads/export ─────────────────────────────────────────────────────
// Returns all leads as CSV
router.get("/export", async (req, res) => {
  try {
    const leads = await prisma.lead.findMany({ orderBy: { createdAt: "desc" } });

    const headers = [
      "ID", "Name", "Email", "Company", "Country",
      "Phone", "Business Type", "Category", "Message", "Date",
    ];
    const rows = leads.map((l) => [
      l.id,
      l.name,
      l.email,
      l.company      ?? "",
      l.country      ?? "",
      l.phone        ?? "",
      l.businessType ?? "",
      l.category     ?? "",
      `"${(l.message ?? "").replace(/"/g, '""')}"`,
      new Date(l.createdAt).toISOString(),
    ]);

    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");

    // Audit the export — downloading all leads is a sensitive data operation
    await audit({
      userId:       req.user.id,
      userEmail:    req.user.email,
      action:       "export",
      resourceType: "lead",
      ip:           getClientIp(req),
      meta:         { count: leads.length },
    });

    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", `attachment; filename="leads-${Date.now()}.csv"`);
    return res.send(csv);
  } catch (err) {
    req.log.error({ err }, "Export leads error");
    return res.status(500).json({ error: "Server error." });
  }
});

// ── GET /api/leads/:id ────────────────────────────────────────────────────────
router.get("/:id", async (req, res) => {
  try {
    const lead = await prisma.lead.findUnique({ where: { id: req.params.id } });
    if (!lead) return res.status(404).json({ error: "Lead not found." });
    return res.json({ data: lead });
  } catch (err) {
    req.log.error({ err }, "Get lead error");
    return res.status(500).json({ error: "Server error." });
  }
});

// ── DELETE /api/leads/:id ─────────────────────────────────────────────────────
router.delete("/:id", async (req, res) => {
  try {
    const lead = await prisma.lead.delete({ where: { id: req.params.id } });

    await audit({
      userId:       req.user.id,
      userEmail:    req.user.email,
      action:       "delete",
      resourceType: "lead",
      resourceId:   lead.id,
      ip:           getClientIp(req),
      meta:         { name: lead.name, email: lead.email },
    });

    req.log.info({ leadId: lead.id, by: req.user.email }, "Lead deleted");

    return res.json({ message: "Lead deleted." });
  } catch (err) {
    if (err.code === "P2025") {
      return res.status(404).json({ error: "Lead not found." });
    }
    req.log.error({ err }, "Delete lead error");
    return res.status(500).json({ error: "Server error." });
  }
});

module.exports = router;
