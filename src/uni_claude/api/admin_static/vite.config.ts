import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';

export default defineConfig({
  root: '.',
  base: '/admin/',
  publicDir: 'public',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    assetsDir: 'assets',
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'index.html'),
      },
    },
    minify: 'esbuild',
    sourcemap: true,
  },
  server: {
    port: 5173,
    proxy: {
      '/admin/api': {
        target: 'http://localhost:8082',
        changeOrigin: true,
      },
      '/admin/ws': {
        target: 'ws://localhost:8082',
        ws: true,
      },
    },
  },
  plugins: [tailwindcss()],
});