const { v2: cloudinary } = require("cloudinary");

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key:    process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure:     true,
});

/**
 * Upload a file buffer to Cloudinary.
 * @param {Buffer} buffer  - File data
 * @param {object} options - Cloudinary upload options (folder, resource_type, etc.)
 * @returns {Promise<{url: string, publicId: string}>}
 */
function uploadBuffer(buffer, options = {}) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(options, (err, result) => {
      if (err) return reject(err);
      resolve({ url: result.secure_url, publicId: result.public_id });
    });
    stream.end(buffer);
  });
}

/**
 * Delete an asset from Cloudinary by public_id.
 * @param {string} publicId
 * @param {object} options  - e.g. { resource_type: "image" }
 */
async function deleteAsset(publicId, options = {}) {
  return cloudinary.uploader.destroy(publicId, options);
}

module.exports = { cloudinary, uploadBuffer, deleteAsset };
