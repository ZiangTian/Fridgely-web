// Writes the launch images iOS shows while Fridgely opens from the Home Screen: the plain
// canvas in the app's light and dark colours, one image per iPhone screen size, so the
// app doesn't flash white before its first frame. Prints the <link> tags for index.html.
//
//   node scripts/launch-images.mjs
//
// The images are one-bit PNGs of a single colour, a few hundred bytes each.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync } from "node:zlib";

// Must match --canvas in src/app/design/theme.css.
const schemes = { light: [0xf6, 0xf3, 0xec], dark: [0x12, 0x14, 0x11] };

// iPhone screens in points, with their scale.
const screens = [
  [440, 956, 3], // 16 Pro Max, 17 Pro Max
  [420, 912, 3], // Air
  [402, 874, 3], // 16 Pro, 17, 17 Pro
  [430, 932, 3], // 14 Pro Max, 15 Plus, 15 Pro Max, 16 Plus
  [393, 852, 3], // 14 Pro, 15, 15 Pro, 16
  [428, 926, 3], // 12 Pro Max, 13 Pro Max, 14 Plus
  [390, 844, 3], // 12, 12 Pro, 13, 13 Pro, 14, 16e
  [375, 812, 3], // X, XS, 11 Pro, 12 mini, 13 mini
  [414, 896, 3], // XS Max, 11 Pro Max
  [414, 896, 2], // XR, 11
  [414, 736, 3], // 8 Plus
  [375, 667, 2], // 8, SE (2nd and 3rd generation)
];

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function solidPNG(width, height, [r, g, b]) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 1; // bit depth
  header[9] = 3; // indexed colour
  // compression, filter and interlace stay 0
  const row = Buffer.alloc(1 + Math.ceil(width / 8)); // filter byte, then every pixel is palette entry 0
  const pixels = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("PLTE", Buffer.from([r, g, b])),
    chunk("IDAT", deflateSync(pixels, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const folder = join(root, "public", "launch");
mkdirSync(folder, { recursive: true });

const links = [];
for (const [width, height, scale] of screens) {
  for (const [scheme, color] of Object.entries(schemes)) {
    const name = `${width * scale}x${height * scale}-${scheme}.png`;
    writeFileSync(join(folder, name), solidPNG(width * scale, height * scale, color));
    links.push(
      `<link rel="apple-touch-startup-image" href="./launch/${name}" media="(device-width: ${width}px) and (device-height: ${height}px) and (-webkit-device-pixel-ratio: ${scale}) and (orientation: portrait) and (prefers-color-scheme: ${scheme})" />`,
    );
  }
}
console.log(links.map((link) => `    ${link}`).join("\n"));
