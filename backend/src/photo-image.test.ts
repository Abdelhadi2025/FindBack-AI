import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { maxPhotoBytes, PhotoError, sanitizePhoto } from './photo-image.js';

const pixels = { width: 30, height: 20, channels: 3 as const, background: '#8b5cf6' };
const failure = (code: PhotoError['code']) => (error: unknown) => error instanceof PhotoError && error.code === code;

test('decodes supported signatures, applies orientation and strips EXIF including GPS', async () => {
  const original = await sharp({ create: pixels }).withMetadata({ orientation: 6 }).withExifMerge({
    IFD0: { Artist: 'Synthetic author' },
    IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '43/1 36/1 0/1', GPSLongitudeRef: 'E', GPSLongitude: '7/1 4/1 0/1' },
  }).jpeg().toBuffer();
  const before = await sharp(original).metadata();
  assert.equal(before.orientation, 6);
  assert(before.exif?.includes(Buffer.from([0x25, 0x88])) || before.exif?.includes(Buffer.from([0x88, 0x25])));
  const cleaned = await sanitizePhoto(original);
  const metadata = await sharp(cleaned.body).metadata();
  assert.equal(metadata.format, 'webp');
  assert.equal(metadata.exif, undefined);
  assert.equal(metadata.xmp, undefined);
  assert.equal(metadata.icc, undefined);
  assert.equal(metadata.orientation, undefined);
  assert.deepEqual([metadata.width, metadata.height], [20, 30]);
  for (const format of ['png', 'webp'] as const) {
    const body = await sharp({ create: pixels }).toFormat(format).toBuffer();
    assert.equal((await sanitizePhoto(body)).width, 30);
  }
});

test('rejects unsupported, invalid, oversized and excessive decoded-size inputs', async () => {
  await assert.rejects(sanitizePhoto(Buffer.from('<svg></svg>')), failure('PHOTO_FORMAT'));
  await assert.rejects(sanitizePhoto(Buffer.from([255, 216, 255, 0, 0])), failure('PHOTO_INVALID'));
  await assert.rejects(sanitizePhoto(Buffer.alloc(maxPhotoBytes + 1)), failure('PHOTO_SIZE'));
  const side = await sharp({ create: { ...pixels, width: 6001, height: 1 } }).png().toBuffer();
  await assert.rejects(sanitizePhoto(side), failure('PHOTO_DIMENSIONS'));
  const area = await sharp({ create: { ...pixels, width: 4500, height: 4500 } }).png().toBuffer();
  await assert.rejects(sanitizePhoto(area), failure('PHOTO_DIMENSIONS'));
  const original = await sharp({ create: { ...pixels, width: 2000, height: 1000 } }).png().toBuffer();
  const { width, height } = await sanitizePhoto(original);
  assert.deepEqual([width, height], [1600, 800]);
  const frames = Buffer.concat([Buffer.alloc(12, 10), Buffer.alloc(12, 240)]);
  const animated = await sharp(frames, { raw: { width: 2, height: 4, channels: 3, pageHeight: 2 } })
    .webp({ delay: [100, 100] }).toBuffer();
  await assert.rejects(sanitizePhoto(animated), failure('PHOTO_INVALID'));
});

test('bounds decoded bytes and rejects unsupported precision before encoding', async () => {
  assert.equal(sharp.concurrency(), 1);
  assert.equal(sharp.cache().memory.max, 0);
  const oversized = await sharp({ create: { ...pixels, width: 4200, height: 3200 } }).png().toBuffer();
  await assert.rejects(sanitizePhoto(oversized), failure('PHOTO_MEMORY'));
  const highDepth = await sharp({ create: pixels }).toColourspace('rgb16').png().toBuffer();
  assert.equal((await sharp(highDepth).metadata()).bitsPerSample, 16);
  await assert.rejects(sanitizePhoto(highDepth), failure('PHOTO_BIT_DEPTH'));
  const jpeg = await sharp({ create: pixels }).jpeg().toBuffer();
  const frame = jpeg.indexOf(Buffer.from([255, 192]));
  assert(frame > 0);
  jpeg[frame + 4] = 12;
  await assert.rejects(sanitizePhoto(jpeg), failure('PHOTO_BIT_DEPTH'));
});
