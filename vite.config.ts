import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  server: {
    host: true,
    watch: {
      ignored: ['**/dist/**'],
    },
  },
  build: {
    emptyOutDir: false,
    chunkSizeWarningLimit: 1200,
  },
});
