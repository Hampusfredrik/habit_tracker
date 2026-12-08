// Renders the app icon to PNGs with the pre-installed Chromium (Playwright).
// Run: npm run icons. The output PNGs are committed in public/.
import { createRequire } from 'node:module';
// CommonJS require honours NODE_PATH, so a globally installed Playwright works too.
const { chromium } = createRequire(import.meta.url)('playwright');
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
// Full-bleed square: iOS and Android apply their own rounded mask.
const svg = (size, inset) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">
<rect width="100" height="100" fill="#2563EB"/>
<g transform="translate(50 50) scale(${inset}) translate(-50 -50)">
<rect x="22" y="22" width="56" height="56" rx="14" fill="none" stroke="#fff" stroke-width="6"/>
<path d="M36 51l10 10 19-21" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
</g></svg>`;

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
