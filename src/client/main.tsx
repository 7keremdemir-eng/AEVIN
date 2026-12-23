import '@fontsource-variable/archivo/wdth.css';
import './styles/base.css';
import './styles/lobby.css';
import './styles/room.css';
import './styles/pages.css';
import { createRoot } from 'react-dom/client';
import { PROTOCOL_VERSION } from '../shared/protocol';
import { App } from './app';
import { asset, PAGES } from './base';
import { savedToken, startClient } from './client';
import { sound } from './sound/sound';
import { useApp } from './state/app';

for (const event of ['pointerdown', 'keydown'] as const)
  addEventListener(event, sound.unlock, { passive: true });

const root = createRoot(document.getElementById('root')!);
if (PAGES) {
  const [{ Salon }, { useHashLocation }] = await Promise.all([
    import('./salon/salon'),
    import('wouter/use-hash-location'),
  ]);
  const relays = localStorage.getItem('tavla.aktarici')?.split(',');
  const salon = new Salon({
    name: `${location.host}${location.pathname} ${PROTOCOL_VERSION}`,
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
