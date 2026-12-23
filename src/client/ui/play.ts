import { useCallback } from 'react';
import { useLocation } from 'wouter';
import { DEFAULT_OPTIONS, type RoomOptions } from '../../shared/options';
import { createRoom, invite } from '../client';
import { RequestFailed } from '../net/connection';
import { messageOf, toast, useApp } from '../state/app';
import { ensureMe } from './identity';

const OPTIONS_KEY = 'tavla.oda';
/** 2: küp herkese açık gelmeye başladı. Önceki kayıtlarda kapalı görünmesi bir seçim değildi. */
const SAVED_AS = 2;

/** En son kurulan odanın ayarları: her seferinde yeniden seçilmesin. */
export function savedOptions(): RoomOptions {
  try {
    const { v, ...saved } = JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? '{}') as Partial<RoomOptions> & {
      v?: number;
    };
    const rules = { ...DEFAULT_OPTIONS.rules, ...saved.rules };
    if (v !== SAVED_AS) rules.cube = DEFAULT_OPTIONS.rules.cube;
    return { ...DEFAULT_OPTIONS, ...saved, rules };
  } catch {
    return DEFAULT_OPTIONS;
  }
}

export const saveOptions = (options: RoomOptions): void =>
  localStorage.setItem(OPTIONS_KEY, JSON.stringify({ v: SAVED_AS, ...options }));

/** Bir masa açan ya da bulan eylemi çalıştırıp o masaya götürür. */
export function useGoToTable(): (find: () => Promise<string>) => Promise<boolean> {
  const [, navigate] = useLocation();
  return useCallback(
    async (find) => {
      if (!(await ensureMe())) return false;
      try {
        navigate(`/oda/${await find()}`);
        return true;
      } catch (error) {
        toast(messageOf(error), 'error');
        const { activeRoom } = useApp.getState();
        if (error instanceof RequestFailed && error.code === 'busy' && activeRoom)
          navigate(`/oda/${activeRoom}`);
        return false;
      }
    },
    [navigate],
  );
}

/** Lobideki birini tavlaya çağırır: masa açılır, davet gider. */
export async function challenge(userId: string): Promise<string> {
  const code = await createRoom(savedOptions());
  await invite(userId).catch((error: unknown) => toast(messageOf(error), 'error'));
  return code;
}
