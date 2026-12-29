import { validatePublishEnvironment } from './src/config/publish-guard';
import { stripEmbeddedEncoders } from './src/config/strip-embedded-encoders';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

// https://vitejs.dev/config/
export default defineConfig(({ command, mode }) => {
validatePublishEnvironment(process.env, command, mode);
// Experimental local MP3 compression (M22-S3): a literal 'true' | 'false' so that a build without the flag folds the guarded
// dynamic import away and ships no encoder Worker, no LAME WebAssembly file and no embedded copy of it.
const experimentalMp3 = (process.env.VITE_EXPERIMENTAL_MP3_COMPRESSION ?? loadEnv(mode, process.cwd(), 'VITE_').VITE_EXPERIMENTAL_MP3_COMPRESSION) === 'true' ? 'true' : 'false';
// Browser stem separation is discontinued: off unless asked for. Also a literal, so a build without the flag ships neither
// the separation screen nor its Worker. Vitest has its own config and sets the variable per test.
const localSeparation = (process.env.VITE_MINISTRY_AUDIO_LOCAL_SEPARATION ?? loadEnv(mode, process.cwd(), 'VITE_').VITE_MINISTRY_AUDIO_LOCAL_SEPARATION) === 'true' ? 'true' : 'false';
// Local rehearsal packages are off in the product; the test-mode build that the e2e specs run against keeps them.
const localRehearsalPackages = process.env.VITE_LOCAL_REHEARSAL_PACKAGES ?? (mode === 'test' ? '1' : '0');
return {
define: { 'import.meta.env.VITE_LOCAL_REHEARSAL_PACKAGES': JSON.stringify(localRehearsalPackages), 'import.meta.env.VITE_MINISTRY_AUDIO_LOCAL_SEPARATION': JSON.stringify(localSeparation),'import.meta.env.VITE_EXPERIMENTAL_MP3_COMPRESSION': JSON.stringify(experimentalMp3),'globalThis.__LOUVAIO_VERIFIED_API__': JSON.stringify(['preview','production'].includes(process.env.VERCEL_ENV || '') ? process.env.VITE_API_URL : ''), 'globalThis.__LOUVAIO_BUILD_ENV__': JSON.stringify(process.env.VERCEL_ENV || 'local') },
  plugins: [
    react(),
    tailwindcss(),
    stripEmbeddedEncoders(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: null,
      manifest: {
        name: 'LouvAIO - Gestão de Louvor',
        short_name: 'LouvAIO',
        description: 'Aplicativo de música e conteúdo cristão.',
        lang: 'pt-BR',
        theme_color: '#0F2A1F',
        background_color: '#F5EFE6',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        scope: '/',
        icons: [
          {
            src: '/branding/pwa/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/branding/pwa/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/branding/pwa/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        cacheId: 'louvaio-app-shell-v1',
        cleanupOutdatedCaches: true,
        importScripts: ['push-sw.js'],
        globPatterns: ['**/*.{js,css,html,ico,png,svg,jpg}', 'audio/upright-kw/*.wav'],
        navigateFallback: null,
        // The precache route must not answer "/" with the precached index.html (that is the start_url of the installed
        // app and would keep serving the old bundle): "/" goes to the network first (see the first route below).
        directoryIndex: null,
        runtimeCaching: [
          {
            // The app's own address: the network first, always. No answer within 3 s (or no network) uses the shell
            // PRECACHED by this worker, which matches the assets this worker serves; nothing is cached at runtime, so a
            // newer shell can never be paired with older assets. Self-contained: the function is serialized into sw.js.
            urlPattern: ({ request, url }) => request.mode === 'navigate' && url.pathname === '/',
            handler: async ({ request }: { request: Request }) => {
              const network = fetch(request);
              const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000));
              try {
                const response = await Promise.race([network, timeout]);
                if (response) return response;
              } catch { /* offline: use the precached shell */ }
              const shell = await caches.match('/index.html', { ignoreSearch: true });
              if (shell) return shell;
              return network.catch(async () => (await caches.match('/offline.html', { ignoreSearch: true })) ?? Response.error());
            },
          },
          {
            urlPattern: ({ request, url }) => request.mode === 'navigate' && url.pathname === '/exercicios-vocais',
            handler: 'NetworkFirst',
            options: {
              cacheName: 'louvaio-vocal-player-navigation-v1',
              precacheFallback: { fallbackURL: '/index.html' },
            },
          },
          {
            urlPattern: ({ request }) => request.mode === 'navigate',
            handler: 'NetworkOnly',
            options: {
              precacheFallback: {
                fallbackURL: '/offline.html',
              },
            },
          },
        ],
      },
    }),
  ],
  worker: {
    format: 'es',
    plugins: () => [stripEmbeddedEncoders()],
  },
  // Dev only: pre-bundling moves onnxruntime-web into node_modules/.vite/deps, where its .wasm files do not exist
  // (the dev server answers with index.html and the session fails with "expected magic word"). The production build is unaffected.
  optimizeDeps: {
    exclude: ['onnxruntime-web'],
  },
  server: {
    port: 5173,
    // Dev only and OPT-IN (LOUVAIO_DEV_COI=1): cross-origin isolation enables SharedArrayBuffer, so the Demucs ONNX Runtime can use
    // multi-threaded WASM. COOP same-origin breaks OAuth/Firebase popups and COEP affects third-party resources, so it is never
    // applied by default and never to the production build. `credentialless` keeps no-cors third-party subresources working.
    headers: process.env.LOUVAIO_DEV_COI === '1' && command === 'serve' ? {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'credentialless',
    } : undefined,
    proxy: process.env.VITE_PROXY_TARGET ? {
      '/api/v1': {
        target: process.env.VITE_PROXY_TARGET,
        changeOrigin: true,
        secure: true,
        headers: process.env.VERCEL_PROTECTION_BYPASS ? {
          'x-vercel-protection-bypass': process.env.VERCEL_PROTECTION_BYPASS,
        } : undefined,
      },
    } : undefined,
  },
}; });
