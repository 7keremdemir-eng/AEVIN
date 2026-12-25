import {
  ArrowLeft,
  CircleArrowOutUpRight,
  Clover,
  Dices,
  DoorOpen,
  Ellipsis,
  Eye,
  Flag,
  FlipVertical2,
  Lightbulb,
  Link2,
  Maximize,
  MessageCircle,
  Settings2,
  ShieldCheck,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { other } from '../../shared/engine';
import { describeOptions, RULESET_NAMES, rulesetOf } from '../../shared/options';
import type { AutoPrefs } from '../../shared/protocol';
import { openSettings } from '../app';
import { enterRoom, exitRoom, sit } from '../client';
import { BoardActions, BoardBanner, Offers } from '../game/board-overlay';
import { BoardView } from '../game/board-view';
import { type RoomDialog, RoomDialogs } from '../game/dialogs';
import { playEffect } from '../game/effects';
import { Lounge } from '../game/lounge';
import { RoomPanel } from '../game/panel';
import { PlayerCard } from '../game/player-card';
import { Result } from '../game/result';
import { isPassing, table, useBottom, useSeat, useTable } from '../game/table';
import { messageOf, toast, useApp } from '../state/app';
import { setSettings, useSettings } from '../state/settings';
import { useMediaQuery, useTitle } from '../ui/hooks';
import { ensureMe } from '../ui/identity';
import { IconButton, Menu, type MenuItem } from '../ui/kit';
import { roomLink, shareLink } from '../ui/share';

/** Yan yatırılmış telefon: sohbet tahtanın üstüne açılır. `room.css` ile aynı eşik. */
const LANDSCAPE = '(max-height: 540px) and (min-aspect-ratio: 1/1)';

export default function RoomPage({ code }: { code: string }) {
  const [closed, setClosed] = useState<string | null>(null);
  const entered = useTable((s) => s.code === code);

  useEffect(() => {
    enterRoom(code, setClosed).catch((error: unknown) => setClosed(messageOf(error)));
    return () => exitRoom(code);
  }, [code]);

  if (closed !== null) return <Closed text={closed} />;
  if (!entered)
    return (
      <div className="loading" role="status">
        <span className="spinner" aria-hidden="true" /> Masaya geçiliyor
      </div>
    );
  return <RoomTable code={code} />;
}

function Closed({ text }: { text: string }) {
  useTitle('Masa bulunamadı · Tavla');
  return (
    <main className="page closed">
      <h1>Bu masa kapalı</h1>
      <p className="muted">{text}</p>
      <p>Odalar boş kalınca kapanır. Lobiden yeni bir masa açıp linkini gönderebilirsin.</p>
      <Link href="/" className="btn" data-variant="primary">
        Lobiye git
      </Link>
    </main>
  );
}

function RoomTable({ code }: { code: string }) {
  const stage = useRef<HTMLDivElement>(null);
  const effects = useRef<HTMLDivElement>(null);
  const [dialog, setDialog] = useState<RoomDialog>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const landscape = useMediaQuery(LANDSCAPE);
  const bottom = useBottom();
  const seat = useSeat();

  useSeatRequest();
  useRoomTitle(code);
  useWakeLock(useTable((s) => s.room?.status === 'playing'));
  useShortcuts();
  useEffect(() => table.onEffect((effect) => void playEffect(effects.current!, effect, table.seat)), []);

  return (
    <main className="room" data-probe={useProbe()}>
      <BoardView stage={stage} bottom={bottom} controller={table} />
      <div className="board-overlay">
        <BoardActions />
        <BoardBanner />
      </div>
      <TopBar code={code} onLeave={() => setDialog('leave')} />
      <PlayerCard side={other(bottom)} place="rival" />
      <div ref={stage} className="stage" />
      <div className="stage-cards">
        <Lounge />
        <Offers />
        <Result />
        <PausedNote />
      </div>
      <PlayerCard side={bottom} place="me" />
      <Dock onDialog={setDialog}>
        {landscape && <ChatToggle open={panelOpen} onToggle={() => setPanelOpen(!panelOpen)} />}
      </Dock>
      {landscape && panelOpen && (
        <button
          type="button"
          className="panel-shade"
          aria-label="Sohbeti kapat"
          onClick={() => setPanelOpen(false)}
        />
      )}
      <div className="panel-slot" data-open={panelOpen}>
        <RoomPanel open={!landscape || panelOpen} />
      </div>
      <div ref={effects} className="effects" aria-hidden="true" />
      <RoomDialogs open={dialog} onClose={() => setDialog(null)} key={`${dialog}${seat}`} />
    </main>
  );
}

// ------------------------------------------------------------- üst çubuk

function TopBar({ code, onLeave }: { code: string; onLeave(): void }) {
  const [, navigate] = useLocation();
  const room = useTable((s) => s.room);
  const game = useTable((s) => s.shown?.game);
  const muted = useSettings((s) => !s.sound);
  const seat = useSeat();
  if (!room) return null;
  const { options, watchers, guests } = room;
  const people = watchers.length + guests;
  const leave = () => {
    if (seat !== null && room.status === 'playing') onLeave();
    else navigate('/');
  };
  return (
    <header className="room-top">
      <IconButton label="Lobiye dön" onClick={leave}>
        <ArrowLeft size={22} />
      </IconButton>
      <h1 title={describeOptions(options)}>
        {options.target === 1 ? 'Tek oyun' : `${options.target} puanlık maç`}
        <small>
          {game ? `${game.no}. oyun` : RULESET_NAMES[rulesetOf(options.rules)]}
          {game && game.cube > 1 && ` · Küp ${game.cube}`}
          {game?.crawford && ' · Küpsüz'}
          {!options.ranked && ' · Dostluk'}
        </small>
      </h1>
      {people > 0 && (
        <span className="watch-count" title={`${people} izleyici`}>
          <Eye size={17} aria-hidden="true" /> <span className="num">{people}</span>
          <span className="visually-hidden">izleyici</span>
        </span>
      )}
      <IconButton
        label="Oda linkini paylaş"
        onClick={() =>
          shareLink(roomLink(code), seat === null ? 'Bu tavla maçını canlı izle!' : 'Maçımızı canlı izle!')
        }
      >
        <Link2 size={21} />
      </IconButton>
      <IconButton label={muted ? 'Sesi aç' : 'Sesi kapat'} onClick={() => setSettings({ sound: muted })}>
        {muted ? <VolumeX size={21} /> : <Volume2 size={21} />}
      </IconButton>
    </header>
  );
}

// ------------------------------------------------------------- alt çubuk

function Dock({ onDialog, children }: { onDialog(dialog: RoomDialog): void; children?: ReactNode }) {
  const room = useTable((s) => s.room);
  const shown = useTable((s) => s.shown);
  const hint = useTable((s) => s.hint);
  const seat = useSeat();
  if (!room) return null;
  const playing = room.status === 'playing' && seat !== null;
  const live = playing && shown?.game.phase !== 'over' && shown?.game.phase !== 'opening';
  const botGame = room.seats.some((s) => s?.bot);
  const canHint =
    botGame && shown?.game.phase === 'move' && shown.game.turn === seat && shown.game.left.length > 0;

  const items: MenuItem[] = [
    { label: 'Zar raporu', icon: <ShieldCheck size={19} />, onSelect: () => onDialog('fair') },
    { label: 'Ayarlar', icon: <Settings2 size={19} />, onSelect: openSettings },
  ];
  if (botGame && seat !== null) {
    const { torpil } = room.seats[seat]!;
    items.unshift({
      label: torpil ? 'Torpili kapat' : 'Torpil yap',
      icon: <Clover size={19} />,
      onSelect: () => table.setTorpil(!torpil),
    });
  }
  if (document.fullscreenEnabled)
    items.push({ label: 'Tam ekran', icon: <Maximize size={19} />, onSelect: toggleFullscreen });
  if (live) items.push({ label: 'Pes et', icon: <Flag size={19} />, onSelect: () => onDialog('resign') });
  if (playing)
    items.push({
      label: 'Masadan ayrıl',
      icon: <DoorOpen size={19} />,
      danger: true,
      onSelect: () => onDialog('leave'),
    });

  return (
    <div className="dock">
      {seat === null ? (
        <button type="button" className="chip" onClick={() => table.turnAround()}>
          <FlipVertical2 size={18} aria-hidden="true" /> Diğer taraftan bak
        </button>
      ) : (
        <AutoToggles auto={room.seats[seat]!.auto} />
      )}
      {canHint && (
        <button
          type="button"
          className="chip"
          title="İpucu (H)"
          onClick={() => (hint ? table.playHint() : void table.askHint())}
        >
          <Lightbulb size={18} aria-hidden="true" /> {hint ? 'Öneriyi oyna' : 'İpucu'}
        </button>
      )}
      <span className="dock-end">
        {children}
        <Menu label="Diğer" icon={<Ellipsis size={22} />} items={items} />
      </span>
    </div>
  );
}

function AutoToggles({ auto }: { auto: AutoPrefs }) {
  return (
    <>
      <button
        type="button"
        className="chip"
        aria-pressed={auto.roll}
        title="Sıra sana gelince zar kendiliğinden atılır"
        onClick={() => table.setAuto({ roll: !auto.roll })}
      >
        <Dices size={18} aria-hidden="true" /> Oto zar
      </button>
      <button
        type="button"
        className="chip"
        aria-pressed={auto.bearOff}
        title="Pulların eve girip temas bitince en az elde bitecek şekilde kendiliğinden toplanır"
        onClick={() => table.setAuto({ bearOff: !auto.bearOff })}
      >
        <CircleArrowOutUpRight size={18} aria-hidden="true" /> Oto toplama
      </button>
    </>
  );
}

function ChatToggle({ open, onToggle }: { open: boolean; onToggle(): void }) {
  const unread = useTable((s) => s.unread);
  return (
    <IconButton label="Sohbet, emoji ve şaka" aria-expanded={open} onClick={onToggle}>
      <MessageCircle size={22} />
      {unread > 0 && <span className="unread num">{unread > 9 ? '9+' : unread}</span>}
    </IconButton>
  );
}

function PausedNote() {
  const paused = useTable((s) => s.match?.paused ?? false);
  const over = useTable((s) => s.shown?.game.phase === 'over');
  if (!paused || over) return null;
  return <p className="stage-note">Oyuncular masada değil; biri dönünce maç kaldığı yerden sürer.</p>;
}

// ------------------------------------------------------------- davranışlar

/** Tahta tuvale çizildiğinden uçtan uca testler ekrandaki durumu buradan okur. */
function useProbe(): string | undefined {
  const shown = useTable((s) => s.shown);
  const rolling = useTable((s) => s.rolling);
  if (!shown) return;
  const { phase, turn, turnNo, no, start, board, dice, left, moves } = shown.game;
  const { score, winner } = shown;
  return JSON.stringify({
    phase,
    turn,
    turnNo,
    no,
    start,
    board,
    dice,
    left,
    moves,
    score,
    winner,
    rolling,
  });
}

const toggleFullscreen = () => {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen().catch(() => {});
};

/** Lobiden "Karşısına otur" ile gelen, sormadan masaya oturur. */
function useSeatRequest(): void {
  const wants = useRef((history.state as { sit?: boolean } | null)?.sit === true);
  useEffect(() => {
    if (!wants.current) return;
    wants.current = false;
    // Sayfa yenilenince yeniden oturmaya kalkmasın.
    history.replaceState(null, '');
    const { room } = useTable.getState();
    if (table.seat !== null || room?.status !== 'waiting' || !room.seats.includes(null)) return;
    ensureMe()
      .then((ok) => (ok ? sit() : null))
      .catch((error: unknown) => toast(messageOf(error), 'error'));
  }, []);
}

function useRoomTitle(code: string): void {
  const names = useTable(
    (s) =>
      s.room?.seats
        .map((x) => x?.name)
        .filter(Boolean)
        .join(' – ') ?? '',
  );
  const me = useApp((s) => s.me?.id);
  const myTurn = useTable((s) => {
    if (!s.shown || !me || s.shown.winner !== null || isPassing(s.shown)) return false;
    const { game } = s.shown;
    if (!['roll', 'move', 'double'].includes(game.phase)) return false;
    const side = game.phase === 'double' ? other(game.turn) : game.turn;
    return s.room?.seats[side]?.id === me;
  });
  useTitle(myTurn ? '● Sıra sende!' : `${names || code} · Tavla`);
}

/** Rakip düşünürken telefonun ekranı kapanmasın. */
function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | undefined;
    let wanted = true;
    const acquire = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        lock = await navigator.wakeLock.request('screen');
        if (!wanted) void lock.release();
      } catch {
        // Pil tasarrufu modunda reddedilebilir; oyun bundan etkilenmez.
      }
    };
    void acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => {
      wanted = false;
      document.removeEventListener('visibilitychange', acquire);
      void lock?.release();
    };
  }, [active]);
}

function useShortcuts(): void {
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
      if (target.closest('input, textarea, select, dialog, [role=menu]')) return;
      const phase = useTable.getState().shown?.game.phase;
      switch (event.key.toLowerCase()) {
        case ' ':
        case 'enter':
          if (target.closest('button, a')) return;
          if (phase === 'roll') table.roll();
          else if (phase === 'move') table.commit();
          else return;
          break;
        case 'z':
          table.undo();
          break;
        case 'k':
          table.double();
          break;
        case 'h':
          if (useTable.getState().room?.seats.some((s) => s?.bot)) void table.askHint();
          break;
        default:
          return;
      }
      event.preventDefault();
    };
    addEventListener('keydown', press);
    return () => removeEventListener('keydown', press);
  }, []);
}
