/** GitHub Pages sürümü: site yalnızca dosyalardan oluşur, sunucusu yoktur. */
export const PAGES = import.meta.env.MODE === 'pages';

/** `public/` altındaki bir dosyanın adresi. */
export const asset = (path: string): string => import.meta.env.BASE_URL + path;

/** Uygulama içi bir yolun başkasına gönderilebilecek tam adresi. */
export const pageUrl = (path: string): string =>
  // Pages yalnızca kök sayfayı bilir; yol # işaretinin ardında taşınır.
  PAGES ? `${location.origin}${location.pathname}#${path}` : location.origin + path;
