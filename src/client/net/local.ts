import { Hub } from '../../server/core/hub';
import { MemoryStore } from '../../server/store/memory-store';
import type { Dial } from './connection';

/**
 * Sunucunun tamamını tarayıcının içinde çalıştırır: internetsiz antrenman ve
 * kurulum gerektirmeyen tanıtım sürümü aynı kodu, aynı kurallarla oynar.
 */
export function createLocalDial(setup?: (hub: Hub) => void): Dial {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const hub: Hub = new Hub(new MemoryStore(), {
    now: Date.now,
    random: Math.random,
    randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)),
    wakeAt(at) {
      clearTimeout(timer);
      if (at !== null) timer = setTimeout(() => hub.tick(), Math.max(0, at - Date.now()));
    },
    log: (message, error) => console.error(message, error ?? ''),
  });
  setup?.(hub);
  return (on) => {
    // Gerçek ağdaki gibi: mesajlar gönderenin işi bitmeden ulaşmaz.
    const conn = hub.open(
      (text) => setTimeout(() => on.message(text)),
      () => on.close(),
    );
    setTimeout(() => on.open());
    return {
      send: (text) => setTimeout(() => hub.message(conn, text)),
      close: () => hub.closed(conn),
    };
  };
}
