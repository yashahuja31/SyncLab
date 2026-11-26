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
      // monaco-editor 0.57 maps `monaco-editor/<path>` to `esm/vs/<path>` in its exports, so y-monaco's
      // older deep import (which already includes `esm/vs/`) must drop that prefix. Only this exact
      // specifier is aliased: a broad pattern also caught the `?worker` imports, which Vite's dev
      // pre-bundler then turned into plain modules with no default export.
      {
        find: /^monaco-editor\/esm\/vs\/editor\/editor\.api\.js$/,
        replacement: 'monaco-editor/editor/editor.api.js',
      },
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
    // No source maps in the shipped build: they would publish the full original source.
    sourcemap: false,
    chunkSizeWarningLimit: 4096,
  },
});
