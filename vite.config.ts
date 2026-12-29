import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  root: 'web',
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    fs: { allow: [root] },
    proxy: { '/api': { target: `http://127.0.0.1:${process.env.PORT || 3001}`, changeOrigin: false } },
  },
  build: { outDir: '../dist/web', emptyOutDir: true },
  test: { root, include: ['tests/**/*.test.ts'], environment: 'node' },
});
