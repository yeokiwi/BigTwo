import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const SERVER = process.env.DEV_SERVER_URL || 'http://localhost:3000';

export default defineConfig({
  plugins: [react()],
  resolve: {
    // The rules engine is shared with the server so the UI can preview moves
    // with exactly the same code that validates them.
    alias: { '@shared': path.resolve(root, '../shared') },
  },
  server: {
    port: 5173,
    fs: { allow: [root, path.resolve(root, '..')] },
    proxy: {
      '/socket.io': { target: SERVER, ws: true, changeOrigin: true },
      '/healthz': { target: SERVER, changeOrigin: true },
    },
  },
  build: { outDir: 'dist', emptyOutDir: true },
});
