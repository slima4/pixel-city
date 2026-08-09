/** Minimal non-interlaced 8-bit RGB/RGBA PNG reader and RGBA writer, no dependencies. */
import { deflateSync, inflateSync } from 'node:zlib';

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const value of buffer) {
    crc ^= value;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function pngChunk(type, data) {
  const typeBytes = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])));
  return Buffer.concat([length, typeBytes, data, checksum]);
}

export function decodePng(buffer) {
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  const colorType = buffer[25];
  if (buffer[24] !== 8 || ![2, 6].includes(colorType) || buffer[28] !== 0) {
    throw new Error('Expected a non-interlaced 8-bit RGB or RGBA PNG.');
  }
  const bytesPerPixel = colorType === 6 ? 4 : 3;
  const idatParts = [];
  let position = 8;
  while (position < buffer.length) {
    const length = buffer.readUInt32BE(position);
    const type = buffer.toString('ascii', position + 4, position + 8);
    if (type === 'IDAT') {
      idatParts.push(buffer.subarray(position + 8, position + 8 + length));
    }
    position += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idatParts));
  const sourceStride = width * bytesPerPixel;
  const decoded = Buffer.alloc(height * sourceStride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (sourceStride + 1)];
    const line = raw.subarray(y * (sourceStride + 1) + 1, (y + 1) * (sourceStride + 1));
    const out = decoded.subarray(y * sourceStride, (y + 1) * sourceStride);
    const previous = y > 0 ? decoded.subarray((y - 1) * sourceStride, y * sourceStride) : undefined;
    for (let x = 0; x < sourceStride; x += 1) {
      const left = x >= bytesPerPixel ? out[x - bytesPerPixel] : 0;
      const up = previous ? previous[x] : 0;
      const upLeft = previous && x >= bytesPerPixel ? previous[x - bytesPerPixel] : 0;
      let value = line[x];
      if (filter === 1) {
        value += left;
      } else if (filter === 2) {
        value += up;
      } else if (filter === 3) {
        value += (left + up) >> 1;
      } else if (filter === 4) {
        const estimate = left + up - upLeft;
        const distLeft = Math.abs(estimate - left);
        const distUp = Math.abs(estimate - up);
        const distUpLeft = Math.abs(estimate - upLeft);
        value +=
          distLeft <= distUp && distLeft <= distUpLeft ? left : distUp <= distUpLeft ? up : upLeft;
      }
      out[x] = value & 0xff;
    }
  }
  if (colorType === 6) {
    return { width, height, pixels: decoded };
  }
  const pixels = Buffer.alloc(width * height * 4);
  for (let source = 0, target = 0; source < decoded.length; source += 3, target += 4) {
    pixels[target] = decoded[source];
    pixels[target + 1] = decoded[source + 1];
    pixels[target + 2] = decoded[source + 2];
    pixels[target + 3] = 0xff;
  }
  return { width, height, pixels };
}

export function encodePng(width, height, pixels) {
  const stride = width * 4;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    pixels.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}
