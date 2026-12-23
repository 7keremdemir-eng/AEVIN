import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { renderPage } from './src/server/core/page';

/** Pages'te önizleme etiketlerini dolduracak sunucu yok; derlerken bir kez yazılır. */
const sharePreview = (site: string): Plugin => ({
  name: 'paylasim-onizlemesi',
  transformIndexHtml: (html) => renderPage(html, { origin: site.replace(/\/$/, ''), pathname: '/' }, null),
});

export default defineConfig(({ mode }) => {
  const pages = mode === 'pages';
  return {
    plugins: [react(), pages && sharePreview(process.env.SITE_URL ?? '')],
    // GitHub Pages siteyi depo adıyla açılan bir klasörden sunar.
    base: pages ? './' : '/',
    build: {
      outDir: pages ? 'dist/pages' : 'dist/client',
      target: 'es2022',
      // three.js tek başına bu sınırı aşar; yalnızca masaya oturunca indirilir.
      chunkSizeWarningLimit: 900,
    },
  };
});
