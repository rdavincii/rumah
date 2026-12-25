import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath, URL } from 'node:url';
import { execSync } from 'node:child_process';

/**
 * App version shown in Settings, updated by every code change:
 * 1.<number of commits> (<short commit>), plus the build date.
 */
function appVersion() {
  const git = (cmd: string) => {
    try {
      return execSync(`git ${cmd}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    } catch {
      return '';
    }
  };
  const count = git('rev-list --count HEAD');
  const sha = (process.env.GITHUB_SHA ?? git('rev-parse HEAD')).slice(0, 7);
  const built = new Date().toLocaleString('en-GB', { timeZone: 'Asia/Kuala_Lumpur', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
  return `${count ? `1.${count}` : (process.env.npm_package_version ?? '1.0')}${sha ? ` (${sha})` : ''} · ${built}`;
}

// `--mode lan` (npm run dev:lan) serves over HTTPS with a self-signed
// certificate so phones on the same Wi-Fi can use the camera (browsers only
// allow camera access on HTTPS or localhost).
export default defineConfig(({ mode }) => ({
  // GitHub Pages serves from /<repo>/; the deploy workflow sets BASE_PATH.
  base: process.env.BASE_PATH ?? '/',
  define: { __APP_VERSION__: JSON.stringify(appVersion()) },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  plugins: [
    react(),
    tailwindcss(),
    ...(mode === 'lan' ? [basicSsl({ name: 'rumah' })] : []),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['favicon.png', 'apple-touch-icon.png'],
      // The big icons are only fetched by the phone when the app is installed: no need to load them for everyone.
      includeManifestIcons: false,
      manifest: {
        name: 'Rumah',
        short_name: 'Rumah',
        description: 'Household inventory, groceries, chores and spending.',
        start_url: '.',
        scope: '.',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#0a0a0b',
        theme_color: '#0a0a0b',
        categories: ['lifestyle', 'productivity', 'shopping'],
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // App shell only. Household data lives in IndexedDB + Google Sheets.
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,wasm}'],
        globIgnores: ['push-sw.js', 'icon-512.png', 'icon-maskable-512.png'],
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
