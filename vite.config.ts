import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    base: process.env.GITHUB_ACTIONS ? './' : '/',
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
      // Inject strict Content-Security-Policy on production builds without breaking Vite dev HMR
      {
        name: 'inject-production-csp',
        apply: 'build',
        transformIndexHtml() {
          const connectOrigins = new Set<string>([
            "'self'",
            'https://*.logic.azure.com',
            'https://*.powerplatform.com',
            'https://*.flow.microsoft.com',
          ]);
          for (const envUrl of [process.env.VITE_READ_FLOW_URL, process.env.VITE_WRITE_FLOW_URL]) {
            if (!envUrl) continue;
            try {
              const parsed = new URL(envUrl.trim());
              if (parsed.protocol === 'https:') {
                connectOrigins.add(parsed.origin);
              }
            } catch {
              // Ignore malformed env values
            }
          }
          const csp = [
            "default-src 'self'",
            "script-src 'self'",
            "worker-src 'self' blob:",
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
            "font-src 'self' https://fonts.gstatic.com data:",
            "img-src 'self' data: blob:",
            `connect-src ${Array.from(connectOrigins).join(' ')}`,
            "object-src 'none'",
            "base-uri 'self'",
            "form-action 'self'",
          ].join('; ');

          return [
            {
              tag: 'meta',
              attrs: {
                'http-equiv': 'Content-Security-Policy',
                content: csp,
              },
              injectTo: 'head-prepend',
            },
          ];
        },
      },
      // Generate a lightweight, zero-dependency PWA Service Worker for offline Home Screen launch
      {
        name: 'generate-pwa-service-worker',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) return;
          const distDir = path.resolve(__dirname, 'dist');
          const assetsDir = path.resolve(distDir, 'assets');
          if (!fs.existsSync(distDir)) return;

          const coreAssets: string[] = [
            './',
            './index.html',
            './manifest.webmanifest',
            './icons/apple-touch-icon.png',
            './icons/icon-192.png',
            './icons/icon-512.png',
            './icons/icon.svg',
          ];

          if (fs.existsSync(assetsDir)) {
            const files = fs.readdirSync(assetsDir);
            for (const file of files) {
              // Precache core entry JS/CSS + main check-in/kiosk chunks for instant offline boot
              if (
                /^index-[^.]+\.(js|css)$/.test(file) ||
                /^(CheckInView|TabletKioskView|SelfCheckInView|SignaturePad)-[^.]+\.js$/.test(file)
              ) {
                coreAssets.push(`./assets/${file}`);
              }
            }
          }

          const cacheVersion = `huiqiantong-shell-${Date.now()}`;
          const swSource = `// Auto-generated PWA Service Worker for 會簽通
const CACHE_NAME = ${JSON.stringify(cacheVersion)};
const PRECACHE_URLS = ${JSON.stringify(coreAssets, null, 2)};

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('huiqiantong-shell-') && k !== CACHE_NAME)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Navigation requests: Network-first with offline fallback to cached app shell
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy));
          }
          return res;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  // Same-origin static assets: Cache-first with dynamic caching for lazy chunks
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      });
    })
  );
});
`;
          fs.writeFileSync(path.join(distDir, 'sw.js'), swSource, 'utf8');
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
