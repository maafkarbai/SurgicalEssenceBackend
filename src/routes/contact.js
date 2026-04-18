const express = require("express");
const { body, validationResult } = require("express-validator");
const prisma = require("../lib/prisma");
const { contactLimiter } = require("../middleware/rateLimit");

const router = express.Router();

const VALID_CATEGORIES = ["surgical", "dental", "beauty", "ophthalmic", "single-use"];

const contactValidation = [
  body("name")
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage("Name must be 2–100 characters."),
  body("email")
    .isEmail()
    .normalizeEmail()
    .withMessage("A valid email address is required."),
  body("phone")
    .optional({ nullable: true, checkFalsy: true })
    .trim()
    .isLength({ max: 30 })
    .withMessage("Phone number is too long."),
  body("company")
    .optional({ nullable: true, checkFalsy: true })
    .trim()
    .isLength({ max: 100 }),
  body("country")
    .optional({ nullable: true, checkFalsy: true })
    .trim()
    .isLength({ max: 100 }),
  body("businessType")
    .optional({ nullable: true, checkFalsy: true })
    .trim()
    .isLength({ max: 100 }),
  body("category")
    .optional({ nullable: true, checkFalsy: true })
    .trim()
    .isIn(VALID_CATEGORIES)
    .withMessage(`Category must be one of: ${VALID_CATEGORIES.join(", ")}.`),
  body("message")
    .trim()
    .isLength({ min: 10, max: 2000 })
    .withMessage("Message must be 10–2000 characters."),
];

// ── POST /api/contact ─────────────────────────────────────────────────────────
// Public — website contact / product inquiry form
router.post("/", contactLimiter, contactValidation, async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(422).json({ errors: errors.array() });
  }

  const { name, email, phone, company, country, businessType, category, message } =
    req.body;

  try {
    const lead = await prisma.lead.create({
      data: {
        name,
        email,
        phone:        phone        || null,
        company:      company      || null,
        country:      country      || null,
        businessType: businessType || null,
        category:     category     || null,
        message,
      },
    });

    req.log.info({ leadId: lead.id, email: lead.email }, "New inquiry submitted");

    return res.status(201).json({
      message: "Thank you for your inquiry. Our team will be in touch shortly.",
    });
  } catch (err) {
    req.log.error({ err }, "Contact form submission failed");
    return res.status(500).json({ error: "Server error. Please try again." });
  }
});

module.exports = router;
