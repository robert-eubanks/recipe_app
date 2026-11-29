const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const heicConvert = require('heic-convert');
const bmp = require('bmp-js');

const MAX_WIDTH = 1600;
const JPEG_QUALITY = 85;

const UNREADABLE_MESSAGE =
  "Couldn't read that file as an image. Supported types: JPEG, PNG, WebP, GIF, TIFF, AVIF, HEIC/HEIF, JPEG XL and BMP";

class UnreadableImageError extends Error {
  constructor(message = UNREADABLE_MESSAGE) {
    super(message);
    this.name = 'UnreadableImageError';
  }
}

// HEIC/HEIF files (iPhone and Mac photos) are ISO-BMFF: "ftyp" at byte 4,
// followed by a brand. The bundled sharp can't decode HEVC, so these need a
// separate decoder.
const HEIF_BRANDS = ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'];
function looksLikeHeif(buffer) {
  return (
    buffer.length > 12 &&
    buffer.toString('latin1', 4, 8) === 'ftyp' &&
    HEIF_BRANDS.includes(buffer.toString('latin1', 8, 12))
  );
}

// JPEG XL: either a bare codestream (FF 0A) or an ISO-BMFF-style container.
// Increasingly served by sites and saved by browsers under a .jpg name.
const JXL_CONTAINER = Buffer.from([0x00, 0x00, 0x00, 0x0c, 0x4a, 0x58, 0x4c, 0x20, 0x0d, 0x0a, 0x87, 0x0a]);
function looksLikeJxl(buffer) {
  return (
    (buffer.length > 2 && buffer[0] === 0xff && buffer[1] === 0x0a) ||
    (buffer.length > 12 && buffer.subarray(0, 12).equals(JXL_CONTAINER))
  );
}

// The WebAssembly decoder can't fetch its own .wasm file under Node, so load it
// from disk once and reuse it. The package is ESM, hence the dynamic import.
let jxlDecoder;
function getJxlDecoder() {
  if (!jxlDecoder) {
    jxlDecoder = (async () => {
      const { init, default: decode } = await import('@jsquash/jxl/decode.js');
      await init(undefined, { wasmBinary: fs.readFileSync(require.resolve('@jsquash/jxl/codec/dec/jxl_dec.wasm')) });
      return decode;
    })();
    jxlDecoder.catch(() => { jxlDecoder = undefined; });
  }
  return jxlDecoder;
}

function looksLikeBmp(buffer) {
  return buffer.length > 26 && buffer[0] === 0x42 && buffer[1] === 0x4d;
}

// Turns formats sharp can't read into something it can. Returns a sharp
// instance, or null if we have no fallback for these bytes.
async function fallbackDecode(buffer) {
  if (looksLikeHeif(buffer)) {
    const jpeg = await heicConvert({ buffer, format: 'JPEG', quality: 0.95 });
    return sharp(Buffer.from(jpeg));
  }
  if (looksLikeJxl(buffer)) {
    const decode = await getJxlDecoder();
    const { width, height, data } = await decode(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength));
    return sharp(Buffer.from(data.buffer, data.byteOffset, data.byteLength), { raw: { width, height, channels: 4 } });
  }
  if (looksLikeBmp(buffer)) {
    const { width, height, data } = bmp.decode(buffer); // data is ABGR
    const rgba = Buffer.alloc(width * height * 4);
    for (let i = 0; i < data.length; i += 4) {
      rgba[i] = data[i + 3]; // R
      rgba[i + 1] = data[i + 2]; // G
      rgba[i + 2] = data[i + 1]; // B
      rgba[i + 3] = 255; // BMP alpha is unreliable; treat as opaque
    }
    return sharp(rgba, { raw: { width, height, channels: 4 } });
  }
  return null;
}

const encodeJpeg = (img) =>
  img
    .rotate()
    .resize({ width: MAX_WIDTH, withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: JPEG_QUALITY, mozjpeg: true })
    .toBuffer();

// Tries sharp first. sharp can read a HEIC's header but not decode its HEVC
// pixels, so that failure only shows up when encoding. Any sharp failure falls
// through to the fallback decoders before we give up.
async function renderJpeg(buffer) {
  const direct = sharp(buffer);
  try {
    const { format } = await direct.metadata();
    if (format === 'svg') {
      throw new UnreadableImageError('SVG images are not supported. Please use a photo format such as JPEG or PNG');
    }
    return await encodeJpeg(direct);
  } catch (err) {
    if (err instanceof UnreadableImageError) throw err;
    let fallback = null;
    try {
      fallback = await fallbackDecode(buffer);
    } catch {
      // fall through to the unreadable error below
    }
    if (!fallback) throw new UnreadableImageError();
    try {
      return await encodeJpeg(fallback);
    } catch {
      throw new UnreadableImageError();
    }
  }
}

// Normalizes an uploaded photo and writes it to uploadsDir. Accepts any common
// image format (detected from the bytes, not the file name or reported type).
// Applies the EXIF orientation, caps the width (never enlarging), flattens
// transparency onto white, and re-encodes as JPEG. Returns the saved filename.
// Throws UnreadableImageError if the bytes aren't a readable image.
async function saveResizedPhoto(buffer, uploadsDir, recipeId) {
  const output = await renderJpeg(buffer);
  const filename = `${recipeId}-${Date.now()}.jpg`;
  await fs.promises.writeFile(path.join(uploadsDir, filename), output);
  return filename;
}

module.exports = { saveResizedPhoto, UnreadableImageError, MAX_WIDTH, JPEG_QUALITY };
