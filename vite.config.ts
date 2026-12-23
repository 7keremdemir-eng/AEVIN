import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist/client',
    target: 'es2022',
    // three.js tek başına bu sınırı aşar; yalnızca masaya oturunca indirilir.
    chunkSizeWarningLimit: 900,
  },
});
