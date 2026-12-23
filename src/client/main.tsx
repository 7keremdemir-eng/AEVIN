import '@fontsource-variable/archivo/wdth.css';
import './styles/base.css';
import './styles/lobby.css';
import './styles/room.css';
import './styles/pages.css';
import { createRoot } from 'react-dom/client';
import { App } from './app';
import { startClient } from './client';
import { sound } from './sound/sound';

for (const event of ['pointerdown', 'keydown'] as const)
  addEventListener(event, sound.unlock, { passive: true });

startClient();
createRoot(document.getElementById('root')!).render(<App />);

if (import.meta.env.PROD && 'serviceWorker' in navigator)
  addEventListener('load', () => void navigator.serviceWorker.register('/sw.js').catch(() => {}));
