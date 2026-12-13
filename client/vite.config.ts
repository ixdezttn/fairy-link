import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  base: './',
  resolve: {
    alias: {
      '@shared': fileURLToPath(new URL('../shared', import.meta.url)),
    },
  },
  server: {
    allowedHosts: true,
    fs: { allow: ['..'] },
    proxy: {
      '/ws': {
        target: 'ws://localhost:2567',
        ws: true,
        rewriteWsOrigin: true,
      },
    },
  },
  build: {
    chunkSizeWarningLimit: 2000,
  },
});
