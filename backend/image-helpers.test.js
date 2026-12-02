const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const sharp = require('sharp');
const { saveResizedPhoto, UnreadableImageError, MAX_WIDTH } = require('./image-helpers');

const fixture = (name) => fs.readFileSync(path.join(__dirname, 'test-fixtures', name));

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'photo-test-'));
}

function solid(width, height, format = 'jpeg', channels = 3, extra = {}) {
  const img = sharp({ create: { width, height, channels, background: { r: 200, g: 50, b: 50, alpha: channels === 4 ? 0 : 1 } } });
  return (format === 'png' ? img.png() : img.jpeg(extra)).toBuffer();
}

test('shrinks wide photos to the max width and saves as jpeg', async () => {
  const dir = tmpDir();
  const name = await saveResizedPhoto(await solid(4000, 3000), dir, 7);
  assert.match(name, /^7-\d+\.jpg$/);
  const meta = await sharp(path.join(dir, name)).metadata();
  assert.strictEqual(meta.width, MAX_WIDTH);
  assert.strictEqual(meta.height, 1200);
  assert.strictEqual(meta.format, 'jpeg');
});

test('does not enlarge small photos', async () => {
  const dir = tmpDir();
  const name = await saveResizedPhoto(await solid(400, 300), dir, 1);
  const meta = await sharp(path.join(dir, name)).metadata();
  assert.strictEqual(meta.width, 400);
});

test('converts png to jpeg and flattens transparency onto white', async () => {
  const dir = tmpDir();
  const name = await saveResizedPhoto(await solid(100, 100, 'png', 4), dir, 2);
  const out = path.join(dir, name);
  assert.strictEqual((await sharp(out).metadata()).format, 'jpeg');
  const { data } = await sharp(out).raw().toBuffer({ resolveWithObject: true });
  assert.ok(data[0] > 240 && data[1] > 240 && data[2] > 240, 'transparent pixels should be white');
});

test('applies EXIF orientation so phone photos are upright', async () => {
  const dir = tmpDir();
  // 300x200 landscape pixels tagged "rotate 90" should come out 200x300.
  const buf = await sharp(await solid(300, 200)).withMetadata({ orientation: 6 }).jpeg().toBuffer();
  const name = await saveResizedPhoto(buf, dir, 3);
  const meta = await sharp(path.join(dir, name)).metadata();
  assert.strictEqual(meta.width, 200);
  assert.strictEqual(meta.height, 300);
});

test('rejects bytes that are not an image, with a readable message', async () => {
  const dir = tmpDir();
  await assert.rejects(saveResizedPhoto(Buffer.from('definitely not an image'), dir, 4), (err) => {
    assert.ok(err instanceof UnreadableImageError);
    assert.match(err.message, /HEIC/);
    assert.doesNotMatch(err.message, /vips|source:|bad seek/);
    return true;
  });
  assert.deepStrictEqual(fs.readdirSync(dir), []);
});

// Every common format becomes a JPEG at the right size with the right colors.
// sample.* is 160x100: left half red-ish, right half dark; top half greenish.
const formats = {
  'HEIC (iPhone/Mac)': () => fixture('sample.heic'),
  'JPEG XL': () => fixture('sample.jxl'),
  'JPEG': () => fixture('sample.jpg'),
  'PNG': () => sharp(fixture('sample.jpg')).png().toBuffer(),
  'WebP': () => sharp(fixture('sample.jpg')).webp().toBuffer(),
  'GIF': () => sharp(fixture('sample.jpg')).gif().toBuffer(),
  'TIFF': () => sharp(fixture('sample.jpg')).tiff().toBuffer(),
  'AVIF': () => sharp(fixture('sample.jpg')).avif().toBuffer(),
};
for (const [label, load] of Object.entries(formats)) {
  test(`accepts ${label} and saves it as a correctly-colored jpeg`, async () => {
    const dir = tmpDir();
    const name = await saveResizedPhoto(await load(), dir, 5);
    const out = path.join(dir, name);
    const meta = await sharp(out).metadata();
    assert.strictEqual(meta.format, 'jpeg');
    assert.strictEqual(meta.width, 160);
    assert.strictEqual(meta.height, 100);
    // Top-left quadrant is red-ish (220,200,90); a swapped channel order would fail this.
    const { data, info } = await sharp(out).raw().toBuffer({ resolveWithObject: true });
    const px = (x, y) => [...data.subarray((y * info.width + x) * info.channels, (y * info.width + x) * info.channels + 3)];
    const [r, g, b] = px(20, 20);
    assert.ok(r > 170 && g > 150 && b < 140, `top-left looked wrong: ${r},${g},${b}`);
    const [r2] = px(140, 80);
    assert.ok(r2 < 80, `bottom-right should be dark, got red=${r2}`);
  });
}

test('rejects SVG with a specific message', async () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>');
  await assert.rejects(saveResizedPhoto(svg, tmpDir(), 6), /SVG/);
});

test('a JPEG XL saved with a .jpg name is detected by its bytes', async () => {
  // The Saveur case: browsers save content-negotiated JXL images as .jpg.
  const name = await saveResizedPhoto(fixture('sample.jxl'), tmpDir(), 8);
  assert.match(name, /\.jpg$/);
});

test('a truncated JPEG XL fails cleanly instead of crashing', async () => {
  await assert.rejects(saveResizedPhoto(fixture('sample.jxl').subarray(0, 40), tmpDir(), 9), UnreadableImageError);
});

test('a truncated HEIC fails cleanly instead of crashing', async () => {
  await assert.rejects(saveResizedPhoto(fixture('sample.heic').subarray(0, 200), tmpDir(), 7), UnreadableImageError);
});

test('BMP is refused with a message saying what to do instead, and nothing is saved', async () => {
  const dir = tmpDir();
  await assert.rejects(saveResizedPhoto(fixture('sample.bmp'), dir, 5), (err) => {
    assert.ok(err instanceof UnreadableImageError);
    assert.match(err.message, /BMP images are not supported.*JPEG or PNG/);
    return true;
  });
  assert.deepStrictEqual(fs.readdirSync(dir), []);
});

test('a HEIC that declares an enormous picture is refused before any decoding', async () => {
  const heic = Buffer.from(fixture('sample.heic'));
  for (let i = heic.indexOf('ispe', 0, 'latin1'); i !== -1; i = heic.indexOf('ispe', i + 4, 'latin1')) {
    heic.writeUInt32BE(30000, i + 8);
    heic.writeUInt32BE(30000, i + 12);
  }
  await assert.rejects(saveResizedPhoto(heic, tmpDir(), 5), /too large to process/);
});

test('the declared size is read correctly from real HEIC and JPEG XL files', () => {
  const { heifPixels, jxlPixels } = require('./image-helpers');
  assert.strictEqual(heifPixels(fixture('sample.heic')), 160 * 100);
  assert.strictEqual(jxlPixels(fixture('sample.jxl')), 160 * 100);
});
