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
