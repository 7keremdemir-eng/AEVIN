import { CircleArrowOutUpRight, Dices, WifiOff } from 'lucide-react';
import { memo, useEffect } from 'react';
import { at, decodeBoard, isShutOut, OFF, other, pipCount, type Side } from '../../shared/engine';
import type { SeatView } from '../../shared/protocol';
import { sound } from '../sound/sound';
import { useServerClock } from '../ui/hooks';
import { Avatar, Button, Rank } from '../ui/kit';
import { table, useSeat, useTable } from './table';

/** Sunucudaki `CLAIM_AFTER` ile aynı: rakip bu kadar yoksa maç bitirilebilir. */
const CLAIM_AFTER = 60_000;

const clock = (ms: number): string => {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

function TurnClock({ endsAt, total, mine }: { endsAt: number; total: number; mine: boolean }) {
  const left = endsAt - useServerClock(true, 200);
  const seconds = Math.ceil(left / 1000);
  useEffect(() => {
    if (mine && seconds > 0 && seconds <= 5) sound.play('tick');
  }, [mine, seconds]);
  return (
    <div className="turn-clock" data-late={seconds <= 10}>
      <span className="num" role="timer">
        {clock(left)}
      </span>
      <i style={{ scale: `${Math.min(1, Math.max(0, left / total))} 1` }} />
    </div>
  );
}

function Away({ since, side }: { since: number; side: Side }) {
  const gone = useServerClock(true, 1000) - since;
  const rival = other(side);
  const mySeat = useSeat();
  const claimable = useTable((s) => s.room?.status === 'playing') && mySeat === rival;
  const wins = useTable((s) => s.match?.ifLeft[side].winner === rival);
  return (
    <span className="away">
      <WifiOff size={14} aria-hidden="true" /> Bağlantısı koptu <span className="num">{clock(gone)}</span>
      {claimable && gone >= CLAIM_AFTER && (
        <Button size="sm" variant="primary" onClick={() => table.claim()}>
          {wins ? 'Galibiyeti al' : 'Maçı bitir'}
        </Button>
      )}
    </span>
  );
}

interface StatusProps {
  seat: SeatView;
  side: Side;
  turn: boolean;
  shutOut: boolean;
}

function Status({ seat, side, turn, shutOut }: StatusProps) {
  const mySeat = useSeat();
  if (!seat.connected && seat.awaySince !== null) return <Away since={seat.awaySince} side={side} />;
  if (shutOut) return <span className="shut-out">Kapılar kapalı</span>;
  if (turn && mySeat === side) return <span className="your-turn">Sıra sende</span>;
  return <Rank user={seat} />;
}

export const PlayerCard = memo(function PlayerCard({ side, place }: { side: Side; place: 'rival' | 'me' }) {
  const room = useTable((s) => s.room);
  const shown = useTable((s) => s.shown);
  const endsAt = useTable((s) => s.match?.turnEndsAt ?? null);
  const paused = useTable((s) => s.match?.paused ?? false);
  const bubble = useTable((s) => s.bubbles[side]);
  const mySeat = useSeat();
  const seat = room?.seats[side] ?? null;

  if (!room || !seat)
    return (
      <section className="player" data-place={place} data-seat={side} data-empty="true">
        <span className="avatar" />
        <div className="player-id">
          <strong>Boş koltuk</strong>
          <small>Rakip bekleniyor</small>
        </div>
      </section>
    );

  const game = shown && shown.winner === null ? shown.game : null;
  const board = game && decodeBoard(game.board);
  const deciding = game && (game.phase === 'double' ? other(game.turn) : game.turn);
  const active = game !== null && game.phase !== 'over' && game.phase !== 'opening' && deciding === side;
  // Rakibin evi kapalıyken el hep geçer; oyuncu neden oynamadığını burada görür.
  const shutOut =
    board !== null && (game?.phase === 'roll' || game?.phase === 'move') && isShutOut(board, side);
  const { turnSeconds } = room.options;

  return (
    <section
      className="player"
      data-place={place}
      data-seat={side}
      data-active={active}
      aria-label={seat.name}
    >
      <span className="player-avatar">
        <Avatar id={seat.avatar} size={48} />
        <span className="disc" data-side={side} title={side === 0 ? 'Açık pullar' : 'Koyu pullar'} />
      </span>
      <div className="player-id">
        <strong>{seat.name}</strong>
        <small>
          <Status seat={seat} side={side} turn={active} shutOut={shutOut} />
          {seat.torpil && <span className="torpil"> · Torpilli</span>}
        </small>
      </div>
      {board && (
        <p className="player-pips" title="Kalan yol: bütün pulları toplamak için gereken toplam zar">
          <span className="num">{pipCount(board, side)}</span>
          <small>{at(board, side, OFF) > 0 ? `${at(board, side, OFF)}/15 toplandı` : 'kalan yol'}</small>
        </p>
      )}
      {shown && (
        <output className="player-score num" aria-label="Skor">
          {shown.score[side]}
        </output>
      )}
      {active && endsAt !== null && turnSeconds > 0 && !paused && (
        <TurnClock endsAt={endsAt} total={turnSeconds * 1000} mine={mySeat === side} />
      )}
      {mySeat !== side && (seat.auto.roll || seat.auto.bearOff) && !seat.bot && (
        <span className="player-auto" title="Otomatik özellikleri açık">
          {seat.auto.roll && <Dices size={14} aria-label="Oto zar açık" />}
          {seat.auto.bearOff && <CircleArrowOutUpRight size={14} aria-label="Oto toplama açık" />}
        </span>
      )}
      {bubble && (
        <p key={bubble.id} className="bubble">
          {bubble.text}
        </p>
      )}
    </section>
  );
});
