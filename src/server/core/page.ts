const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const escapeHtml = (text: string): string => text.replace(/[&<>"]/g, (c) => ESCAPES[c]!);

export const DEFAULT_PREVIEW = {
  title: 'Tavla · Arkadaşlarınla canlı oyna',
  description:
    'Oda kur, linki gönder, gerçekçi tahtada canlı tavla oyna. İzleyiciler, sohbet, şakalar ve skor tablosu.',
};

/** `/oda/K7QX3P` → "K7QX3P" */
export const roomCodeOf = (pathname: string): string | null =>
  /^\/oda\/([a-z0-9]{4,12})\/?$/i.exec(pathname)?.[1]?.toUpperCase() ?? null;

/**
 * index.html içindeki `<!--meta-->` bloğunu bu adrese özel başlık ve sosyal
 * önizleme etiketleriyle doldurur: WhatsApp'ta "Kerem seni tavlaya çağırıyor".
 */
export function renderPage(
  html: string,
  url: { origin: string; pathname: string },
  preview: { title: string; description: string } | null,
): string {
  const { title, description } = preview ?? DEFAULT_PREVIEW;
  const [t, d] = [escapeHtml(title), escapeHtml(description)];
  const address = escapeHtml(url.origin + url.pathname);
  const image = escapeHtml(`${url.origin}/og.jpg`);
  const block = [
    `<title>${t}</title>`,
    `<meta name="description" content="${d}" />`,
    '<meta property="og:type" content="website" />',
    '<meta property="og:site_name" content="Tavla" />',
    '<meta property="og:locale" content="tr_TR" />',
    `<meta property="og:title" content="${t}" />`,
    `<meta property="og:description" content="${d}" />`,
    `<meta property="og:url" content="${address}" />`,
    `<meta property="og:image" content="${image}" />`,
    '<meta property="og:image:width" content="1200" />',
    '<meta property="og:image:height" content="630" />',
    '<meta name="twitter:card" content="summary_large_image" />',
  ].join('\n    ');
  return html.replace(/<!--meta-->[\s\S]*?<!--\/meta-->/, () => block);
}

export const SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self' ws: wss:",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'self'",
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};
