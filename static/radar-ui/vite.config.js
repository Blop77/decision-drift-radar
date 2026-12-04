import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Forge serves the built files from a relative path inside its iframe.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { outDir: 'build', emptyOutDir: true, chunkSizeWarningLimit: 2000 }
});
