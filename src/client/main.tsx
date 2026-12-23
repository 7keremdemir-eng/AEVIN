import '@fontsource-variable/archivo/wdth.css';
import './styles/base.css';
import './styles/lobby.css';
import './styles/room.css';
import './styles/pages.css';
import { createRoot } from 'react-dom/client';
import { PROTOCOL_VERSION } from '../shared/protocol';
import { App } from './app';
import { asset } from './base';
import { savedToken, startClient } from './client';
import { sound } from './sound/sound';
import { useApp } from './state/app';

for (const event of ['pointerdown', 'keydown'] as const)
  addEventListener(event, sound.unlock, { passive: true });

const root = createRoot(document.getElementById('root')!);
if (import.meta.env.MODE === 'pages') {
  const [{ Salon }, { useHashLocation }] = await Promise.all([
    import('./salon/salon'),
    import('wouter/use-hash-location'),
  ]);
  // Buluşma yeri adresten türer; aynı sayfanın farklı yazılışları ayrı yer sayılmasın.
  const site = `${location.host}${location.pathname}`.replace(/index\.html$/, '').toLowerCase();
  const relays = localStorage.getItem('tavla.aktarici')?.split(',');
  const salon = new Salon({
    name: `${site} ${PROTOCOL_VERSION}`,
    ...(relays && { relays }),
    token: savedToken,
    onSolo: (solo) => useApp.setState({ solo }),
  });
  startClient(salon.dial);
  root.render(<App hook={useHashLocation} />);
} else {
  startClient();
  root.render(<App />);
}

if (import.meta.env.PROD && 'serviceWorker' in navigator)
  addEventListener('load', () => void navigator.serviceWorker.register(asset('sw.js')).catch(() => {}));
