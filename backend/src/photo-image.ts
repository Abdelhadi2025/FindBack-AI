import sharp from 'sharp';

sharp.concurrency(1);
sharp.cache(false);

let processing = false;
export function claimPhotoProcessing() {
  if (processing) return undefined;
  processing = true;
  return () => { processing = false; };
}

export const maxPhotoBytes = 5 * 1024 * 1024;
const maxInputSide = 6000;
const maxInputPixels = 20_000_000;
const maxDecodedBytes = 48 * 1024 * 1024;
const maxOutputSide = 1600;
const pngHeader = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const failures = {
  PHOTO_FORMAT: { status: 415, text: 'Upload a JPEG, PNG or WebP image.' },
  PHOTO_SIZE: { status: 413, text: 'Photo exceeds the upload size limit.' },
  PHOTO_DIMENSIONS: { status: 422, text: 'Photo exceeds the image dimension or pixel limits.' },
  PHOTO_BIT_DEPTH: { status: 422, text: 'This image sample depth is unsupported.' },
  PHOTO_MEMORY: { status: 422, text: 'Photo exceeds the decoded memory limit.' },
  PHOTO_INVALID: { status: 422, text: 'The photo is malformed or animated.' },
  PHOTO_NOT_FOUND: { status: 404, text: 'The stored photo was not found.' },
  PHOTO_BUSY: { status: 503, text: 'Another photo upload is being processed.' },
  PHOTO_STORAGE_UNAVAILABLE: { status: 503, text: 'Photo storage is temporarily unavailable.' },
} as const;

export class PhotoError extends Error {
  readonly status: number;

  constructor(readonly code: keyof typeof failures) {
    super(failures[code].text);
    this.status = failures[code].status;
  }
}

function signature(bytes: Buffer) {
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'jpeg';
  if (bytes.subarray(0, 8).equals(pngHeader)) return 'png';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return undefined;
}

function jpegPrecision(bytes: Buffer) {
  let offset = 2;
  while (offset + 3 < bytes.length && bytes[offset++] === 255) {
    while (bytes[offset] === 255) offset++;
    const marker = bytes[offset++];
    if (marker === 0xda || marker === 0xd9 || offset + 2 > bytes.length) return;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    const length = bytes.readUInt16BE(offset);
    if (length < 2 || offset + length > bytes.length) return;
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return length >= 8 ? bytes[offset + 2] : undefined;
    }
    offset += length;
  }
}

export async function sanitizePhoto(bytes: Buffer) {
  if (bytes.length > maxPhotoBytes) throw new PhotoError('PHOTO_SIZE');
  const format = signature(bytes);
  if (!format) throw new PhotoError('PHOTO_FORMAT');
  if (format === 'jpeg') {
    const precision = jpegPrecision(bytes);
    if (precision === undefined) throw new PhotoError('PHOTO_INVALID');
    if (precision !== 8) throw new PhotoError('PHOTO_BIT_DEPTH');
  }
  // Read only the header for the explicit dimension checks. The decoder also enforces its own pixel limit.
  const metadata = await sharp(bytes, { limitInputPixels: false }).metadata()
    .catch(() => { throw new PhotoError('PHOTO_INVALID'); });
  const { width, height, channels, depth, bitsPerSample = 8, pages = 1 } = metadata;
  if (metadata.format !== format || pages !== 1 || !width || !height || !channels || channels > 4) {
    throw new PhotoError('PHOTO_INVALID');
  }
  if (depth !== 'uchar' || ![1, 2, 4, 8].includes(bitsPerSample)) throw new PhotoError('PHOTO_BIT_DEPTH');
  if (width > maxInputSide || height > maxInputSide || width * height > maxInputPixels) {
    throw new PhotoError('PHOTO_DIMENSIONS');
  }
  // Account for expanded 8-bit samples and up to four working channels, including alpha.
  const bytesPerSample = Math.ceil(bitsPerSample / 8);
  if (width * height * Math.max(channels, 4) * bytesPerSample > maxDecodedBytes) throw new PhotoError('PHOTO_MEMORY');
  const output = await sharp(bytes, { limitInputPixels: maxInputPixels, failOn: 'warning' })
    .autoOrient().resize(maxOutputSide, maxOutputSide, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82 }).toBuffer({ resolveWithObject: true })
    .catch(() => { throw new PhotoError('PHOTO_INVALID'); });
  if (output.data.length > maxPhotoBytes) throw new PhotoError('PHOTO_SIZE');
  return { body: output.data, width: output.info.width, height: output.info.height, bytes: output.data.length };
}
