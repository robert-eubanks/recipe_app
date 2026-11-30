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


// ---- size checks for the fallback decoders ----
// sharp refuses absurd dimensions on its own, but the WebAssembly/pure-JS
// fallbacks decode first and ask questions later: a few kilobytes can declare a
// picture that needs gigabytes. Read the declared size from the header first.
const MAX_FALLBACK_PIXELS = { heif: 50e6, jxl: 25e6, bmp: 25e6 };

class ImageTooLargeError extends UnreadableImageError {
  constructor(pixels) {
    super(`That image is too large to process (about ${Math.round(pixels / 1e6)} megapixels). Please resize it and try again`);
    this.name = 'ImageTooLargeError';
  }
}

// HEIF stores each image's size in an "ispe" box: 4 bytes version/flags, then width and height.
function heifPixels(buffer) {
  let max = 0;
  for (let i = buffer.indexOf('ispe', 0, 'latin1'); i !== -1 && i + 16 <= buffer.length; i = buffer.indexOf('ispe', i + 4, 'latin1')) {
    max = Math.max(max, buffer.readUInt32BE(i + 8) * buffer.readUInt32BE(i + 12));
  }
  return max || null;
}

function bmpPixels(buffer) {
  return Math.abs(buffer.readInt32LE(18)) * Math.abs(buffer.readInt32LE(22));
}

// JPEG XL: the codestream starts with a size header, read here LSB-first.
const JXL_RATIOS = [null, [1, 1], [12, 10], [4, 3], [3, 2], [16, 9], [5, 4], [2, 1]];
function jxlCodestream(buffer) {
  if (buffer[0] === 0xff && buffer[1] === 0x0a) return buffer.subarray(2);
  for (let pos = 12; pos + 8 <= buffer.length; ) { // skip the signature box, then walk the boxes
    let size = buffer.readUInt32BE(pos);
    const type = buffer.toString('latin1', pos + 4, pos + 8);
    let header = 8;
    if (size === 1) { size = Number(buffer.readBigUInt64BE(pos + 8)); header = 16; }
    if (size === 0) size = buffer.length - pos;
    if (size < header) return null;
    if (type === 'jxlc') return buffer.subarray(pos + header, pos + size);
    if (type === 'jxlp') return buffer.subarray(pos + header + 4, pos + size);
    pos += size;
  }
  return null;
}
function jxlPixels(buffer) {
  const data = jxlCodestream(buffer);
  if (!data || data.length < 8) return null;
  let bitPos = 0;
  const bits = (n) => {
    let value = 0;
    for (let i = 0; i < n; i++, bitPos++) value += ((data[bitPos >> 3] >> (bitPos & 7)) & 1) * 2 ** i;
    return value;
  };
  const u32Size = () => {
    const widths = [9, 13, 18, 30];
    return bits(widths[bits(2)]) + 1;
  };
  const small = bits(1);
  const height = small ? (bits(5) + 1) * 8 : u32Size();
  const ratio = bits(3);
  const width = ratio === 0 ? (small ? (bits(5) + 1) * 8 : u32Size()) : Math.floor((height * JXL_RATIOS[ratio][0]) / JXL_RATIOS[ratio][1]);
  return width * height;
}

function checkDeclaredSize(kind, buffer) {
  const pixels = { heif: heifPixels, jxl: jxlPixels, bmp: bmpPixels }[kind](buffer);
  if (!pixels) throw new UnreadableImageError();
  if (pixels > MAX_FALLBACK_PIXELS[kind]) throw new ImageTooLargeError(pixels);
}

// Turns formats sharp can't read into something it can. Returns a sharp
// instance, or null if we have no fallback for these bytes.
async function fallbackDecode(buffer) {
  if (looksLikeHeif(buffer)) {
    checkDeclaredSize('heif', buffer);
    const jpeg = await heicConvert({ buffer, format: 'JPEG', quality: 0.95 });
    return sharp(Buffer.from(jpeg));
  }
  if (looksLikeJxl(buffer)) {
    checkDeclaredSize('jxl', buffer);
    const decode = await getJxlDecoder();
    const { width, height, data } = await decode(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength));
    return sharp(Buffer.from(data.buffer, data.byteOffset, data.byteLength), { raw: { width, height, channels: 4 } });
  }
  if (looksLikeBmp(buffer)) {
    checkDeclaredSize('bmp', buffer);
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
    } catch (fallbackErr) {
      if (fallbackErr instanceof ImageTooLargeError) throw fallbackErr;
      // otherwise fall through to the unreadable error below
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

module.exports = { saveResizedPhoto, UnreadableImageError, ImageTooLargeError, jxlPixels, heifPixels, MAX_WIDTH, JPEG_QUALITY };
