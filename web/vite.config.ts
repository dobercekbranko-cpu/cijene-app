/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
// @ts-expect-error plain JavaScript
import { ocrFiles } from './scripts/ocr-files.mjs'

// base: './' keeps every asset path relative, so the same build works on
// Cloudflare static hosting and inside the Capacitor Android wrapper.
export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    ocrFiles(),
    VitePWA({
      // Inside the Android app every file is on the phone already.
      disable: process.env.VITE_NATIVE === '1',
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'Cijene – usporedba cijena u trgovinama',
        short_name: 'Cijene',
        description: 'Gdje je vaša košarica najjeftinija? Službeni cjenici trgovina u vašoj blizini.',
        lang: 'hr',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#f5f7f6',
        theme_color: '#102a43',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Offline shell: the app's own files. Answers with prices are kept by src/lib/offline.ts,
        // so that the app always knows, and says, when it shows saved prices.
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // The reader of receipts is big and few need it: it is fetched when used, then kept.
        globIgnores: ['**/ocr/**'],
        runtimeCaching: [{ urlPattern: /\/ocr\//, handler: 'CacheFirst', options: { cacheName: 'ocr-7' } }],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        navigateFallback: 'index.html',
        importScripts: ['price-alerts.js'], // the check of followed prices, where the browser allows it
      },
    }),
  ],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
  },
})
