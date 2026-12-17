import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath, URL } from 'node:url';

// `--mode lan` (npm run dev:lan) serves over HTTPS with a self-signed
// certificate so phones on the same Wi-Fi can use the camera (browsers only
// allow camera access on HTTPS or localhost).
export default defineConfig(({ mode }) => ({
  // GitHub Pages serves from /<repo>/; the deploy workflow sets BASE_PATH.
  base: process.env.BASE_PATH ?? '/',
  define: { __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? '0.1.0') },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  plugins: [
    react(),
    tailwindcss(),
    ...(mode === 'lan' ? [basicSsl({ name: 'rumah' })] : []),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Rumah',
        short_name: 'Rumah',
        description: 'Household inventory, groceries, chores and spending.',
        start_url: '.',
        scope: '.',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#f2f2f7',
        theme_color: '#f2f2f7',
        categories: ['lifestyle', 'productivity', 'shopping'],
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // App shell only. Household data lives in IndexedDB + Google Sheets.
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        globIgnores: ['push-sw.js'],
        cleanupOutdatedCaches: true,
        // Push notification handlers (public/push-sw.js).
        importScripts: ['push-sw.js'],
        // Item photos (Google Drive thumbnails): load once, then straight from the phone.
        runtimeCaching: [
          {
            urlPattern: ({ url }) =>
              (url.hostname === 'drive.google.com' && url.pathname.startsWith('/thumbnail')) ||
              url.hostname.endsWith('googleusercontent.com') ||
              url.hostname.endsWith('openfoodfacts.org'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'rumah-photos',
              expiration: { maxEntries: 400, maxAgeSeconds: 60 * 60 * 24 * 90 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  server: { port: 5180 },
  preview: { port: 5180 },
  build: { target: 'es2022', sourcemap: false, chunkSizeWarningLimit: 1200 },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
}));
