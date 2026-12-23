import type { BotLevel } from '../bot';
import type { RoomOptions } from '../shared/options';
import {
  type ClientNotice,
  type ClientRequest,
  type LeaderRow,
  type Period,
  PROTOCOL_VERSION,
  type Profile,
  type Replay,
  type RoomSummary,
  type ServerMessage,
} from '../shared/protocol';
import type { AvatarId } from '../shared/social';
import { PAGES } from './base';
import { randomSeed, table, useTable } from './game/table';
import { Connection, type Dial, dialSocket } from './net/connection';
import { sound } from './sound/sound';
import { type Lobby, messageOf, toast, useApp } from './state/app';

const TOKEN_KEY = 'tavla.anahtar';

let token = localStorage.getItem(TOKEN_KEY) ?? undefined;
let connection: Connection;
/** Sayfaların şu an istediği abonelikler; bağlantı kopup gelince yenilenir. */
let wantLobby = false;
let wantRoom: string | null = null;

export const savedToken = (): string | undefined => token;

function keep(next: string | null): void {
  if (!next) return;
  token = next;
  localStorage.setItem(TOKEN_KEY, next);
}

export function startClient(dial: Dial = dialSocket): void {
  connection = new Connection(dial, {
    token: () => token,
    status: (status) => useApp.setState({ status }),
    message: receive,
  });
  table.connect({ notify, request });
  connection.start();
}

export const serverNow = (): number => connection.serverNow();
export const notify = (body: ClientNotice): void => connection.notify(body);
export const request = <T>(body: ClientRequest): Promise<T> => connection.request<T>(body);

function receive(message: ServerMessage): void {
  switch (message.t) {
    case 'welcome':
      if (message.v !== PROTOCOL_VERSION) {
        // Pages'te masaları eski sürümde kalmış bir sekme yürütüyorsa birazdan bu sekme devralır.
        if (!PAGES || message.v > PROTOCOL_VERSION) useApp.setState({ outdated: true });
        return;
      }
      // Anahtar artık geçerli değilse saklamayı bırak; yeni ad seçilince yenisi gelir.
      // Pages'te masaları yürüten tarayıcı bu oyuncuyu henüz duymamış olabilir; anahtar kalır.
      if (token && !message.me && !PAGES) {
        token = undefined;
        localStorage.removeItem(TOKEN_KEY);
      }
      useApp.setState({ greeted: true, me: message.me, activeRoom: message.activeRoom });
      if (wantLobby) notify({ t: 'lobby.watch', on: true });
      if (wantRoom)
        void request({ t: 'room.enter', code: wantRoom }).catch((error) => roomClosed(messageOf(error)));
      return;
    case 'me':
      useApp.setState({ me: message.me, activeRoom: message.activeRoom });
      table.identityChanged();
      return;
    case 'lobby': {
      const { rooms, online, guests, chat, recent } = message;
      useApp.setState({ lobby: { rooms, online, guests, chat, recent } });
      return;
    }
    case 'lobby+':
      useApp.setState(({ lobby }) => ({ lobby: lobby && patchLobby(lobby, message) }));
      return;
    case 'room':
      table.snapshot(message);
      return;
    case 'meta':
      table.meta(message.room);
      return;
    case 'g':
      table.event(message.seq, message.ev, message.m);
      return;
    case 'chat':
      table.chat(message.msg);
      return;
    case 'fx':
      table.effect(message);
      return;
    case 'invite':
      if (useTable.getState().code === message.invite.code) return;
      sound.play('chime');
      useApp.setState({ invite: message.invite });
      return;
    case 'closed':
      if (message.code === wantRoom) roomClosed(message.text);
      return;
    case 'toast':
      toast(message.text, message.level);
      return;
  }
}

function patchLobby(lobby: Lobby, patch: Extract<ServerMessage, { t: 'lobby+' }>): Lobby {
  let { rooms } = lobby;
  if (patch.rooms || patch.gone) {
    const byCode = new Map<string, RoomSummary>(rooms.map((room) => [room.code, room]));
    for (const room of patch.rooms ?? []) byCode.set(room.code, room);
    for (const code of patch.gone ?? []) byCode.delete(code);
    rooms = [...byCode.values()];
  }
  return {
    rooms,
    online: patch.online ?? lobby.online,
    guests: patch.guests ?? lobby.guests,
    chat: patch.chat ? [...lobby.chat, patch.chat].slice(-60) : lobby.chat,
    recent: patch.recent ? [patch.recent, ...lobby.recent].slice(0, 12) : lobby.recent,
  };
}

// ------------------------------------------------------------- lobi

let lobbyViewers = 0;

/** Lobi verisini izlemeye başlar; dönen fonksiyon bırakır. */
export function watchLobby(): () => void {
  lobbyViewers++;
  if (!wantLobby) {
    wantLobby = true;
    notify({ t: 'lobby.watch', on: true });
  }
  return () => {
    lobbyViewers--;
    // Sayfa değişirken bırakıp hemen yeniden istemeyelim.
    setTimeout(() => {
      if (lobbyViewers > 0 || !wantLobby) return;
      wantLobby = false;
      notify({ t: 'lobby.watch', on: false });
    }, 300);
  };
}

export const sayInLobby = (text: string): void => notify({ t: 'lobby.chat', text });

// ------------------------------------------------------------- oda

/** Oda kapandığında ya da bulunamadığında oda sayfası bunu dinler. */
let onRoomClosed: (text: string) => void = () => {};

function roomClosed(text: string): void {
  wantRoom = null;
  table.reset();
  onRoomClosed(text);
}

export async function enterRoom(code: string, closed: (text: string) => void): Promise<void> {
  wantRoom = code;
  onRoomClosed = closed;
  // Henüz bağlanmadıysak karşılama gelince girilecek.
  if (!useApp.getState().greeted || useApp.getState().status !== 'online') return;
  await request({ t: 'room.enter', code });
}

export function exitRoom(code: string): void {
  if (wantRoom !== code) return;
  wantRoom = null;
  // Aynı anda başka bir odaya geçiliyorsa sunucu eskisinden kendisi çıkarır.
  setTimeout(() => {
    if (wantRoom !== null) return;
    notify({ t: 'room.exit' });
    table.reset();
  });
}

export async function createRoom(options: RoomOptions, bot?: BotLevel): Promise<string> {
  const { code } = await request<{ code: string }>({
    t: 'room.create',
    options,
    seed: randomSeed(),
    ...(bot && { bot }),
  });
  return code;
}

export async function quickMatch(): Promise<string> {
  return (await request<{ code: string }>({ t: 'room.quick', seed: randomSeed() })).code;
}

export const sit = (): Promise<{ side: 0 | 1 }> => request({ t: 'room.sit', seed: randomSeed() });
export const stand = (): void => notify({ t: 'room.stand' });
export const callBot = (level: BotLevel): void => notify({ t: 'room.bot', level });
export const invite = (to: string): Promise<null> => request({ t: 'room.invite', to });

// ------------------------------------------------------------- kimlik

export async function register(name: string, avatar: AvatarId): Promise<void> {
  keep((await request<{ token: string | null }>({ t: 'register', name, avatar })).token);
}

export const updateProfile = (name: string, avatar: AvatarId): Promise<null> =>
  request({ t: 'profile.update', name, avatar });

export const createDeviceCode = (): Promise<{ code: string; expiresAt: number }> =>
  request({ t: 'device.code' });

export async function linkDevice(code: string): Promise<void> {
  keep((await request<{ token: string }>({ t: 'device.link', code })).token);
}

export async function logout(): Promise<void> {
  await request({ t: 'logout' });
  token = undefined;
  localStorage.removeItem(TOKEN_KEY);
}

// ------------------------------------------------------------- tablolar

export const fetchLeaders = (period: Period): Promise<LeaderRow[]> => request({ t: 'leaderboard', period });
export const fetchProfile = (user: string): Promise<Profile> => request({ t: 'profile', user });
export const fetchReplay = (match: string): Promise<Replay> => request({ t: 'replay', match });
