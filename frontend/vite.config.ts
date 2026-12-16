import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      manifest: false,
      includeAssets: [
        'manifest.webmanifest',
        'logos/hsg-telangana-logo.png',
        'logos/wfis-emblem.png',
        'icons/icon-192.png',
        'icons/icon-512.png',
      ],
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,ico,webmanifest,geojson}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [
          /\/app-version\.json/i,
          /\/firebase-messaging-sw\.js$/i,
          /\/google[a-z0-9]+\.html$/i,
          /\/robots\.txt$/i,
          /\/sitemap\.xml$/i,
          /^\/health(\.json|\/|$)/i,
          /^\/privacy(\/|$)/i,
          /^\/terms(\/|$)/i,
          /^\/analytics(\/|$)/i,
        ],
        runtimeCaching: [
          {
            urlPattern: /\/app-version\.json.*/i,
            handler: 'NetworkOnly',
          },
          {
            urlPattern: /\/mediapipe\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'mediapipe-offline-models',
            },
          },
          {
            urlPattern: /^https:\/\/(nominatim\.openstreetmap\.org|photon\.komoot\.io)\/.*/i,
            handler: 'NetworkOnly',
          },
          {
            urlPattern: /^https:\/\/.*\.supabase\.co\/.*/i,
            handler: 'NetworkOnly',
          },
        ],
      },
    }),
  ],
  build: {
    sourcemap: false,
    chunkSizeWarningLimit: 900,
  },
});
