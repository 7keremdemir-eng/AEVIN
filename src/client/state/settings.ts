import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { type AutoPrefs, DEFAULT_AUTO } from '../../shared/protocol';

export interface Settings {
  theme: string;
  view: '3d' | '2d';
  quality: 'auto' | 'high' | 'low';
  /** Toplama tepsisi solda. */
  flipped: boolean;
  sound: boolean;
  volume: number;
  /** Zar adını sesli söyle ("şeş beş"). */
  voice: boolean;
  haptics: boolean;
  /** Oynatılabilir pulları ve hedefleri işaretle. */
  hints: boolean;
  /** Pulun gidebileceği tek yer varsa dokununca oyna. */
  oneTap: boolean;
  /** Şakalar ve tepkiler görünsün. */
  fx: boolean;
  /** Sohbet balonları görünsün. */
  bubbles: boolean;
  auto: AutoPrefs;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'sedef',
  view: '3d',
  quality: 'auto',
  flipped: false,
  sound: true,
  volume: 0.8,
  voice: false,
  haptics: true,
  hints: true,
  oneTap: true,
  fx: true,
  bubbles: true,
  auto: DEFAULT_AUTO,
};

export const useSettings = create<Settings>()(
  persist((): Settings => DEFAULT_SETTINGS, {
    name: 'tavla.ayarlar',
    version: 1,
    merge: (saved, current) => {
      const stored = (saved ?? {}) as Partial<Settings>;
      return { ...current, ...stored, auto: { ...current.auto, ...stored.auto } };
    },
  }),
);

export function setSettings(patch: Partial<Settings>): void {
  useSettings.setState(patch);
}

/** Zayıf telefonlarda düşük çözünürlük ve gölge; kullanıcı isterse değiştirir. */
export function effectiveQuality(quality: Settings['quality']): 'high' | 'low' {
  if (quality !== 'auto') return quality;
  const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;
  return memory <= 3 || navigator.hardwareConcurrency <= 4 ? 'low' : 'high';
}
