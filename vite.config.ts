import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // GitHub Pages project site: https://sepehrmohebbi18.github.io/gamemo-pro-pwa/
  base: '/gamemo-pro-pwa/',
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173
  },
  build: {
    outDir: 'dist',
    sourcemap: false
  }
});
