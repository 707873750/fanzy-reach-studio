import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const directory = fileURLToPath(new URL('../build-resources/', import.meta.url));
const source = path.join(directory, 'icon-source.png');
const png = size => sharp(source).resize(size, size, { fit: 'contain' }).png().toBuffer();
await fs.writeFile(path.join(directory, 'icon.png'), await png(1024));

// Windows ICO: include native sizes for shortcuts, the taskbar and Explorer.
const sizes = [16, 24, 32, 48, 64, 128, 256];
const images = await Promise.all(sizes.map(png));
const header = Buffer.alloc(6 + sizes.length * 16);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
images.forEach((image, index) => {
  const entry = 6 + index * 16;
  header[entry] = sizes[index] % 256;
  header[entry + 1] = sizes[index] % 256;
  header.writeUInt16LE(1, entry + 4);
  header.writeUInt16LE(32, entry + 6);
  header.writeUInt32LE(image.length, entry + 8);
  header.writeUInt32LE(offset, entry + 12);
  offset += image.length;
});
await fs.writeFile(path.join(directory, 'icon.ico'), Buffer.concat([header, ...images]));

// Modern macOS ICNS entries contain PNG data, including Retina resolutions.
const types = [['icp4', 16], ['icp5', 32], ['icp6', 64], ['ic07', 128],
  ['ic08', 256], ['ic09', 512], ['ic10', 1024], ['ic11', 32], ['ic12', 64],
  ['ic13', 256], ['ic14', 512]];
const chunks = await Promise.all(types.map(async ([type, size]) => {
  const image = await png(size);
  const entry = Buffer.alloc(8);
  entry.write(type, 0, 4, 'ascii');
  entry.writeUInt32BE(image.length + 8, 4);
  return Buffer.concat([entry, image]);
}));
const icnsHeader = Buffer.alloc(8);
icnsHeader.write('icns');
icnsHeader.writeUInt32BE(8 + chunks.reduce((total, chunk) => total + chunk.length, 0), 4);
await fs.writeFile(path.join(directory, 'icon.icns'), Buffer.concat([icnsHeader, ...chunks]));
console.log('Generated icon.png, icon.ico and icon.icns from icon-source.png');
