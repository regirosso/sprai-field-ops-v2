import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// Carpeta donde GitHub Pages publica la app. Si algun dia se usa un dominio propio, cambiar a '/'.
const BASE = '/sprai-field-ops-v2/';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  
  return {
    // 🚀 AQUÍ VA LA PROPIEDAD BASE PARA GITHUB PAGES
    base: BASE,

    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'prompt',
        includeAssets: ['icons/*.png'],
        manifest: {
          name: 'SprAI Field Ops',
          short_name: 'SprAI',
          description: 'Auditoría e instalación de sistemas SprAI en campo',
          theme_color: '#1B7340',
          background_color: '#0B2B1A',
          display: 'standalone',
          orientation: 'portrait',
          id: BASE,
          start_url: BASE,
          scope: BASE,
          lang: 'es',
          icons: [
            { src: `${BASE}icons/icon-192.png`, sizes: '192x192', type: 'image/png' },
            { src: `${BASE}icons/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
          ]
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
          cleanupOutdatedCaches: true,
          runtimeCaching: [
            {
              // Archivos de las tipografias (para que se vean igual sin conexion despues de la primera vez)
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-files',
                cacheableResponse: { statuses: [0, 200] },
                expiration: { maxEntries: 20, maxAgeSeconds: 31536000 }
              }
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: { maxEntries: 10, maxAgeSeconds: 31536000 }
              }
            }
          ]
        }
      })
    ],
    define: {
      'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY ?? ''),
    },
    resolve: {
      alias: { '@': path.resolve(__dirname, '.') },
    },
  };
});
