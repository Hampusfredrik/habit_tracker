// Renders the app icon to PNGs with the pre-installed Chromium (Playwright).
// Run: npm run icons. The output PNGs are committed in public/.
import { createRequire } from 'node:module';
// CommonJS require honours NODE_PATH, so a globally installed Playwright works too.
const { chromium } = createRequire(import.meta.url)('playwright');
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
// The icon: a 3×3 grid of rounded tiles, some lit, like days in the Overview.
// Recreated as vector art from the owner's 1024 px design (tiles 174.5 px with
// a 35.5 px gap from x/y 215, corner radius ≈ 40 px), scaled to a 100 viewBox.
// Also written to public/favicon.svg.
const ON = '#5BE49B';
const OFF = '#30584B';
const LIT = [[0, 0, 1], [1, 0, 1], [0, 1, 0]];
export const ART = LIT.flatMap((row, r) =>
  row.map((on, c) => `<rect x="${21 + c * 20.5}" y="${21 + r * 20.5}" width="17" height="17" rx="3.9" fill="${on ? ON : OFF}"/>`),
).join('');
export const BG = '#0F3D2E';

// Full-bleed square: iOS and Android apply their own rounded mask.
const svg = (size, inset) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">
<rect width="100" height="100" fill="${BG}"/>
<g transform="translate(50 50) scale(${inset}) translate(-50 -50)">${ART}</g></svg>`;

const icons = [
  ['apple-touch-icon.png', 180, 1],
  ['pwa-192x192.png', 192, 1],
  ['pwa-512x512.png', 512, 1],
  // Maskable icons need the important content inside the central safe zone.
  ['pwa-maskable-512x512.png', 512, 0.8],
];

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const [name, size, inset] of icons) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0">${svg(size, inset)}</body></html>`);
  await page.screenshot({ path: path.join(out, name), omitBackground: false, clip: { x: 0, y: 0, width: size, height: size } });
  console.log('wrote', name);
}
await browser.close();

// The browser-tab icon, with its own rounded corners.
fs.writeFileSync(path.join(out, 'favicon.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="${BG}"/>${ART.replace(/\n/g, '')}</svg>\n`);
console.log('wrote favicon.svg');
