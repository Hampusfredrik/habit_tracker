// Renders the app icon to PNGs with the pre-installed Chromium (Playwright).
// Run: npm run icons. The output PNGs are committed in public/.
import { createRequire } from 'node:module';
// CommonJS require honours NODE_PATH, so a globally installed Playwright works too.
const { chromium } = createRequire(import.meta.url)('playwright');
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
// The icon: a tilted, slightly shy checkbox with a check mark that overshoots
// the box. Also written to public/favicon.svg.
export const ART = `<g transform="rotate(-9 50 54)">
<rect x="18" y="26" width="58" height="58" rx="16" fill="#fff" stroke="#1B1F3B" stroke-width="5"/>
<circle cx="34" cy="47" r="5" fill="#1B1F3B"/><circle cx="51" cy="45" r="5" fill="#1B1F3B"/>
<circle cx="35.6" cy="45.5" r="1.6" fill="#fff"/><circle cx="52.6" cy="43.5" r="1.6" fill="#fff"/>
<ellipse cx="28" cy="58" rx="4.5" ry="2.6" fill="#FF8FA3" opacity=".8"/>
<path d="M33 62 l11 10 l40 -50" fill="none" stroke="#1B1F3B" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M33 62 l11 10 l40 -50" fill="none" stroke="#2563EB" stroke-width="7.5" stroke-linecap="round" stroke-linejoin="round"/>
</g>`;
export const BG = '#FFC83D';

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
