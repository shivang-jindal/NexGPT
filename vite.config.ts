import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
    host: true,
    fs: {
      // The WhatsApp bridge keeps a Chromium profile and a locked session
      // database under `sidecar/`. Watching those makes Vite's file watcher
      // throw EBUSY and crash the dev server, so they are strictly excluded.
      strict: false,
      deny: ['.env', '.env.*', '*.{crt,pem}', 'sidecar/**'],
    },
  },
  // Keep the bridge's runtime-only deps out of the module graph.
  optimizeDeps: {
    exclude: ['whatsapp-web.js', 'puppeteer', 'qrcode'],
  },
  build: {
    // recharts + date-fns are large and only needed on some routes. Splitting
    // them keeps the initial payload well under the default 500 kB warning.
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('recharts') || id.includes('d3-') || id.includes('victory')) {
            return 'charts';
          }
          if (id.includes('date-fns')) return 'dates';
          if (id.includes('react-router')) return 'router';
          if (id.includes('lucide-react')) return 'icons';
          if (id.includes('react-dom') || id.includes('/react/') || id.includes('scheduler')) {
            return 'react';
          }
          if (id.includes('zustand')) return 'state';
          return 'vendor';
        },
      },
    },
    chunkSizeWarningLimit: 600,
  },
});
