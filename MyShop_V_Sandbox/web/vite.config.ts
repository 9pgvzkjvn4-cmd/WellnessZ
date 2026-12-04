import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The production build is copied into the API's wwwroot (see sandbox/docker/api.Dockerfile).
export default defineConfig({
  plugins: [react()],
  build: { outDir: 'dist', sourcemap: false, assetsInlineLimit: 0 },
  server: { port: 5173, proxy: { '/api': 'http://localhost:8080', '/img': 'http://localhost:8080' } },
});
