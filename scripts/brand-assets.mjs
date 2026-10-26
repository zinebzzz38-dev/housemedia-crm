// Builds the app's logo files and icons from the official House Media logo.
//
//   node scripts/brand-assets.mjs
//
// Source: public/brand/LOGO.JPG.jpg (the official logo as supplied: black "HM" monogram and "HOUSE MEDIA" wordmark on an
// off-white A4 page). The source is never modified. Outputs are faithful derivatives: the empty page margins are trimmed
// (the logo itself is neither cropped nor distorted), and the off-white background becomes transparency computed from
// each pixel's lightness, so anti-aliased edges stay smooth. Two inks: the logo's own near-black for light backgrounds,
// and an off-white for the dark theme.
// Uses sharp, which Next.js already installs for image optimisation (no new dependency).

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

const ROOT = join(import.meta.dirname, "..");
const SOURCE = join(ROOT, "public", "brand", "LOGO.JPG.jpg");
const OUT = join(ROOT, "public", "brand");
const APP = join(ROOT, "src", "app");

// Measured on the source (scripts output them too): page colour, ink colour, the inked area, and the empty band
// between the monogram and the wordmark.
const PAGE = [255, 249, 249];
const INK_DARK = [19, 13, 13];
const INK_LIGHT = [241, 244, 248]; // matches the dark theme's heading colour (--color-slate-900 in dark mode)
const PAD = 8;

const { data, info } = await sharp(SOURCE).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const W = info.width;
const H = info.height;
const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const pageLum = lum(...PAGE);
const inkLum = lum(...INK_DARK);

// Bounding box of the ink and the gap that separates the monogram from the wordmark.
let minX = W, minY = H, maxX = 0, maxY = 0;
const inkRows = new Array(H).fill(0);
for (let y = 0; y < H; y += 1) {
  for (let x = 0; x < W; x += 1) {
    const i = (y * W + x) * 3;
    if (lum(data[i], data[i + 1], data[i + 2]) < 128) {
      inkRows[y] += 1;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
  }
}
let markBottom = minY;
while (markBottom < maxY && inkRows[markBottom + 1] > 0) markBottom += 1;
console.log(`source ${W}x${H}; logo ${minX},${minY} → ${maxX},${maxY}; monogram ends at row ${markBottom}`);

/** RGBA buffer of a region with transparency from lightness, in the given ink colour, plus PAD on each side. */
function extract(x0, y0, x1, y1, ink) {
  const w = x1 - x0 + 1 + 2 * PAD;
  const h = y1 - y0 + 1 + 2 * PAD;
  const out = Buffer.alloc(w * h * 4);
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const i = (y * W + x) * 3;
      let a = (pageLum - lum(data[i], data[i + 1], data[i + 2])) / (pageLum - inkLum);
      a = a < 0.04 ? 0 : Math.min(1, a); // JPEG noise on the page becomes fully transparent
      const o = ((y - y0 + PAD) * w + (x - x0 + PAD)) * 4;
      out[o] = ink[0]; out[o + 1] = ink[1]; out[o + 2] = ink[2]; out[o + 3] = Math.round(a * 255);
    }
  }
  return sharp(out, { raw: { width: w, height: h, channels: 4 } });
}

const outputs = [
  ["house-media-logo.png", minY, maxY, INK_DARK],
  ["house-media-logo-light.png", minY, maxY, INK_LIGHT],
  ["house-media-mark.png", minY, markBottom, INK_DARK],
  ["house-media-mark-light.png", minY, markBottom, INK_LIGHT],
];
for (const [name, y0, y1, ink] of outputs) {
  const info = await extract(minX, y0, maxX, y1, ink).png({ compressionLevel: 9 }).toFile(join(OUT, name));
  console.log(`public/brand/${name}: ${info.width}x${info.height}`);
}

// Icons: the monogram in its own ink on the logo's page colour, centred with the same margins at every size.
async function tile(size, { rounded }) {
  const mark = await extract(minX, minY, maxX, markBottom, INK_DARK).png().toBuffer();
  const inner = Math.round(size * 0.68);
  const resized = await sharp(mark).resize({ width: inner, height: inner, fit: "inside" }).toBuffer();
  const radius = rounded ? Math.round(size * 0.22) : 0;
  const background = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${radius}" fill="rgb(${PAGE.join(",")})"/></svg>`,
  );
  return sharp(background).composite([{ input: resized, gravity: "center" }]).png({ compressionLevel: 9 }).toBuffer();
}

writeFileSync(join(APP, "icon.png"), await tile(256, { rounded: true }));
writeFileSync(join(APP, "apple-icon.png"), await tile(180, { rounded: false })); // iOS rounds the corners itself
console.log("src/app/icon.png: 256x256, src/app/apple-icon.png: 180x180");

// favicon.ico with PNG-encoded 16, 32 and 48 px images (the ICO format allows PNG entries).
const sizes = [16, 32, 48];
const images = await Promise.all(sizes.map((s) => tile(s, { rounded: true })));
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
sizes.forEach((s, n) => {
  const e = 6 + 16 * n;
  header.writeUInt8(s, e); header.writeUInt8(s, e + 1); header.writeUInt8(0, e + 2); header.writeUInt8(0, e + 3);
  header.writeUInt16LE(1, e + 4); header.writeUInt16LE(32, e + 6);
  header.writeUInt32LE(images[n].length, e + 8); header.writeUInt32LE(offset, e + 12);
  offset += images[n].length;
});
writeFileSync(join(APP, "favicon.ico"), Buffer.concat([header, ...images]));
console.log("src/app/favicon.ico: 16, 32, 48 px");
