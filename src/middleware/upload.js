const multer = require("multer");

const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const ALLOWED_PDF_TYPES   = ["application/pdf"];
const MAX_IMAGE_SIZE = 5 * 1024 * 1024;  // 5 MB
const MAX_PDF_SIZE   = 20 * 1024 * 1024; // 20 MB

// Store in memory — we stream directly to Cloudinary
const storage = multer.memoryStorage();

function fileFilter(allowedTypes) {
  return (req, file, cb) => {
    if (allowedTypes.includes(file.mimetype)) return cb(null, true);
    cb(Object.assign(new Error(`Invalid file type: ${file.mimetype}`), { status: 400 }));
  };
}

const imageUpload = multer({
  storage,
  limits: { fileSize: MAX_IMAGE_SIZE },
  fileFilter: fileFilter(ALLOWED_IMAGE_TYPES),
});

const pdfUpload = multer({
  storage,
  limits: { fileSize: MAX_PDF_SIZE },
  fileFilter: fileFilter(ALLOWED_PDF_TYPES),
});

// Unified: single image or single PDF, determined by field name
const anyUpload = multer({
  storage,
  limits: { fileSize: MAX_PDF_SIZE },
  fileFilter: fileFilter([...ALLOWED_IMAGE_TYPES, ...ALLOWED_PDF_TYPES]),
});

module.exports = { imageUpload, pdfUpload, anyUpload };
