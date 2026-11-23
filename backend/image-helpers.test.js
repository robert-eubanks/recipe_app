const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const sharp = require('sharp');
const { saveResizedPhoto, MAX_WIDTH } = require('./image-helpers');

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

test('rejects bytes that are not an image', async () => {
  const dir = tmpDir();
  await assert.rejects(saveResizedPhoto(Buffer.from('definitely not an image'), dir, 4));
  assert.deepStrictEqual(fs.readdirSync(dir), []);
});
