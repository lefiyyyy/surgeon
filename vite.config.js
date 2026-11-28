import { defineConfig } from 'vite';

// CrazyGames requires relative paths only (game is served from a sub-path / iframe).
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    target: 'es2019',
    sourcemap: false,
    chunkSizeWarningLimit: 2000,
    assetsInlineLimit: 0,
  },
  server: { host: '127.0.0.1', port: 5173 },
});
