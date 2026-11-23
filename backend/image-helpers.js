const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const MAX_WIDTH = 1600;
const JPEG_QUALITY = 85;

// Normalizes an uploaded photo and writes it to uploadsDir. Applies the EXIF
// orientation, caps the width (never enlarging), flattens transparency onto
// white, and re-encodes as JPEG. Returns the saved filename.
// Throws if the bytes aren't a readable image.
async function saveResizedPhoto(buffer, uploadsDir, recipeId) {
  const output = await sharp(buffer)
    .rotate()
    .resize({ width: MAX_WIDTH, withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: JPEG_QUALITY, mozjpeg: true })
    .toBuffer();
  const filename = `${recipeId}-${Date.now()}.jpg`;
  await fs.promises.writeFile(path.join(uploadsDir, filename), output);
  return filename;
}

module.exports = { saveResizedPhoto, MAX_WIDTH, JPEG_QUALITY };
