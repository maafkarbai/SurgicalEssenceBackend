const express = require("express");
const { imageUpload, pdfUpload } = require("../middleware/upload");
const { uploadBuffer, deleteAsset } = require("../lib/cloudinary");
const { requireHybridAuth, requireRole } = require("../middleware/hybridAuth");

const router = express.Router();

// All upload endpoints require admin auth
router.use(requireHybridAuth, requireRole("admin"));

// ── POST /api/upload/image ────────────────────────────────────────────────────
// Body: multipart/form-data, field "image"
// Optional query: ?folder=products|press-releases|team (default: general)
router.post("/image", imageUpload.single("image"), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: "No image file provided." });
  }

  const folder = ["products", "press-releases", "team", "blog", "banners"]
    .includes(req.query.folder)
    ? `surgical-essence/${req.query.folder}`
    : "surgical-essence/general";

  try {
    const result = await uploadBuffer(req.file.buffer, {
      folder,
      resource_type: "image",
      // Auto-generate a public_id from the original filename (without extension)
      use_filename: true,
      unique_filename: true,
    });

    return res.status(201).json({ url: result.url, publicId: result.publicId });
  } catch (err) {
    req.log.error({ err }, "Cloudinary image upload error");
    return res.status(500).json({ error: "Upload failed." });
  }
});

// ── POST /api/upload/pdf ──────────────────────────────────────────────────────
// Body: multipart/form-data, field "pdf"
// Optional query: ?folder=catalogs|datasheets (default: documents)
router.post("/pdf", pdfUpload.single("pdf"), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: "No PDF file provided." });
  }

  const folder = ["catalogs", "datasheets"]
    .includes(req.query.folder)
    ? `surgical-essence/${req.query.folder}`
    : "surgical-essence/documents";

  try {
    const result = await uploadBuffer(req.file.buffer, {
      folder,
      resource_type: "raw",
      use_filename: true,
      unique_filename: true,
    });

    return res.status(201).json({ url: result.url, publicId: result.publicId });
  } catch (err) {
    req.log.error({ err }, "Cloudinary PDF upload error");
    return res.status(500).json({ error: "Upload failed." });
  }
});

// ── DELETE /api/upload ────────────────────────────────────────────────────────
// Body: { publicId, resourceType? }
router.delete("/", async (req, res) => {
  const { publicId, resourceType = "image" } = req.body;

  if (!publicId || typeof publicId !== "string") {
    return res.status(400).json({ error: "publicId is required." });
  }

  // Prevent deleting assets outside surgical-essence/ folder
  if (!publicId.startsWith("surgical-essence/")) {
    return res.status(403).json({ error: "Cannot delete assets outside this project." });
  }

  try {
    await deleteAsset(publicId, { resource_type: resourceType });
    return res.json({ success: true });
  } catch (err) {
    req.log.error({ err }, "Cloudinary delete error");
    return res.status(500).json({ error: "Delete failed." });
  }
});

module.exports = router;
