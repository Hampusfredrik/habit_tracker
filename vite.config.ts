/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// GitHub Pages serves the app at https://<user>.github.io/<repo>/, so `base`
// must be '/<repo>/'. Source: Vite docs, "Deploying a Static Site → GitHub Pages"
// https://github.com/vitejs/vite/blob/main/docs/guide/static-deploy.md
const BASE = '/habit_tracker/';

export default defineConfig({
  base: BASE,
  // Sent with feedback, so it's clear which version it is about.
  define: { __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? 'dev') },
  plugins: [
    react(),
    // PWA manifest + Workbox service worker.
    // Source: https://github.com/vite-pwa/docs/blob/main/guide/pwa-minimal-requirements.md
    // and https://github.com/vite-pwa/docs/blob/main/guide/register-service-worker.md
    VitePWA({
      registerType: 'autoUpdate',
      // Registered in src/lib/updates.ts (checks for and loads new versions).
      injectRegister: false,
      includeAssets: ['favicon.svg', 'apple-touch-icon.png', 'robots.txt'],
      manifest: {
        name: 'Rutiner',
        short_name: 'Rutiner',
        description: 'Rutiner att bocka av och loggar för det som händer under dagen.',
        lang: 'sv-SE',
        dir: 'ltr',
        scope: BASE,
        start_url: BASE,
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#F6F7F9',
        theme_color: '#F6F7F9',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Precache everything needed to start offline, fonts included.
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,webmanifest}'],
        navigateFallback: `${BASE}index.html`,
        // Push notifications for reminders (public/push-sw.js).
        importScripts: ['push-sw.js'],
        // A new version takes over at once (src/lib/updates.ts then reloads the page).
        skipWaiting: true,
        clientsClaim: true,
      },
    }),
  ],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.ts'],
  },
});
