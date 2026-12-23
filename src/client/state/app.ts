import { create } from 'zustand';
import type { ChatMessage, Invite, MatchRow, Me, OnlineUser, RoomSummary } from '../../shared/protocol';
import type { Status } from '../net/connection';

export interface Lobby {
  rooms: RoomSummary[];
  online: OnlineUser[];
  guests: number;
  chat: ChatMessage[];
  recent: MatchRow[];
}

export interface Toast {
  id: number;
  level: 'info' | 'error';
  text: string;
}

export interface AppState {
  status: Status;
  /** Sunucu yenilendi, sayfanın yeniden yüklenmesi gerekiyor. */
  outdated: boolean;
  /** Pages sürümünde arkadaşlara ulaşılamıyor; yalnızca bu tarayıcıda oynanabilir. */
  solo: boolean;
  /** İlk karşılama geldi: kimliğimizin olup olmadığı artık belli. */
  greeted: boolean;
  me: Me | null;
  activeRoom: string | null;
  lobby: Lobby | null;
  invite: Invite | null;
  toasts: Toast[];
}

export const useApp = create<AppState>(() => ({
  status: 'connecting',
  outdated: false,
  solo: false,
  greeted: false,
  me: null,
  activeRoom: null,
  lobby: null,
  invite: null,
  toasts: [],
}));

let toastId = 0;

export function toast(text: string, level: Toast['level'] = 'info'): void {
  const id = ++toastId;
  useApp.setState(({ toasts }) => ({
    // Aynı uyarı üst üste binmesin.
    toasts: [...toasts.filter((t) => t.text !== text), { id, level, text }].slice(-3),
  }));
  setTimeout(() => dismissToast(id), level === 'error' ? 5000 : 3200);
}

export function dismissToast(id: number): void {
  useApp.setState(({ toasts }) => ({ toasts: toasts.filter((t) => t.id !== id) }));
}

export const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : 'Beklenmeyen bir hata oldu.';
