import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const apiTarget = process.env.VITE_DEV_API_TARGET ?? 'http://localhost:4000';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Read VITE_* variables (e.g. VITE_CLERK_PUBLISHABLE_KEY) from the repository-root .env.
  envDir: '../../',
  resolve: {
    alias: [
      // monaco-editor 0.57 maps `monaco-editor/<path>` to `esm/vs/<path>` in its exports, so older deep
      // imports that already include `esm/vs/` (y-monaco does) must drop that prefix.
      { find: /^monaco-editor\/esm\/vs\/(.*)$/, replacement: 'monaco-editor/$1' },
    ],
  },
  server: {
    port: 3000,
    strictPort: true,
    proxy: {
      '/api': { target: apiTarget, changeOrigin: false },
      '/ws': { target: apiTarget, ws: true },
      '/events': { target: apiTarget, ws: true },
    },
  },
  build: {
    target: 'es2022',
    sourcemap: true,
    chunkSizeWarningLimit: 4096,
  },
});
