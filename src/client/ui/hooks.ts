import { type RefObject, useEffect, useRef, useState } from 'react';
import { serverNow } from '../client';

/** Sunucu saatini belirli aralıkla tazeleyerek verir (geri sayımlar için). */
export function useServerClock(active: boolean, every = 250): number {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    if (!active) return;
    setNow(serverNow());
    const timer = setInterval(() => setNow(serverNow()), every);
    return () => clearInterval(timer);
  }, [active, every]);
  return now;
}

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);
  return matches;
}

/** Öğenin ekrandaki genişliği; ölçülene kadar 0. */
export function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry!.contentRect.width)));
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

export function useTitle(title: string): void {
  useEffect(() => {
    document.title = title;
  }, [title]);
}

type Load<T> = { state: 'loading' } | { state: 'ready'; data: T } | { state: 'failed'; error: string };

/** Sorgu sonucunu yükler; `key` değişince ya da `enabled` olunca yeniden ister. */
export function useQuery<T>(key: string, load: () => Promise<T>, enabled: boolean): Load<T> {
  const [result, setResult] = useState<{ key: string; load: Load<T> }>({ key, load: { state: 'loading' } });
  // biome-ignore lint/correctness/useExhaustiveDependencies: `load` her çizimde yenilenir; anahtar yeterli
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    load().then(
      (data) => current && setResult({ key, load: { state: 'ready', data } }),
      (error: unknown) =>
        current &&
        setResult({
          key,
          load: { state: 'failed', error: error instanceof Error ? error.message : 'Yüklenemedi.' },
        }),
    );
    return () => {
      current = false;
    };
  }, [key, enabled]);
  return result.key === key ? result.load : { state: 'loading' };
}

const relative = new Intl.RelativeTimeFormat('tr', { numeric: 'auto', style: 'long' });

export function ago(at: number, now = Date.now()): string {
  const minutes = Math.round((at - now) / 60_000);
  if (minutes > -1) return 'az önce';
  if (minutes > -60) return relative.format(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (hours > -24) return relative.format(hours, 'hour');
  const days = Math.round(hours / 24);
  if (days > -30) return relative.format(days, 'day');
  return new Date(at).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
}
