import { ChevronUp } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'wouter';
import { other, type Side } from '../../shared/engine';
import type { EndReason } from '../../shared/game';
import type { DiceStats, MatchView, RoomView } from '../../shared/protocol';
import { useServerClock } from '../ui/hooks';
import { Avatar, Button } from '../ui/kit';
import { table, useSeat, useTable } from './table';

const signed = (n: number): string =>
  `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toLocaleString('tr-TR', { maximumFractionDigits: 1 })}`;

/** Oyun ya da maç bitince açılan sonuç kartı; küçültülüp tahtaya bakılabilir. */
export function Result() {
  const room = useTable((s) => s.room);
  const shown = useTable((s) => s.shown);
  const [hidden, setHidden] = useState('');
  if (!room || !shown || shown.game.phase !== 'over' || !shown.game.result) return null;
  if (!room.seats[0] || !room.seats[1]) {
    // Maç bitti ve biri kalktı: davet kartı bunun yerini alır.
    if (room.status === 'waiting') return null;
  }
  const key = `${shown.id}:${shown.game.no}:${shown.winner}`;
  if (hidden === key)
    return (
      <Button className="btn result-peek" onClick={() => setHidden('')}>
        <ChevronUp size={18} aria-hidden="true" /> Sonucu göster
      </Button>
    );
  const minimize = () => setHidden(key);
  return shown.winner === null ? (
    <GameResultCard room={room} shown={shown} onHide={minimize} />
  ) : (
    <MatchResultCard room={room} shown={shown} winner={shown.winner} onHide={minimize} />
  );
}

interface CardProps {
  room: RoomView;
  shown: MatchView;
  onHide(): void;
}

function GameResultCard({ room, shown, onHide }: CardProps) {
  const seat = useSeat();
  const nextAt = useTable((s) => s.match?.nextGameAt ?? null);
  const paused = useTable((s) => s.match?.paused ?? false);
  const left = Math.max(0, Math.ceil(((nextAt ?? 0) - useServerClock(nextAt !== null)) / 1000));
  const { winner, kind, points, reason } = shown.game.result!;
  const mars = kind === 'gammon' ? 'Mars!' : kind === 'backgammon' ? 'Katmerli mars!' : null;
  const mine = seat !== null ? room.seats[seat] : null;
  return (
    <section className="result" data-won={seat === null ? undefined : winner === seat} aria-live="polite">
      {mars && <strong className="mars">{mars}</strong>}
      <h2>
        {seat === winner ? 'Oyunu aldın' : `${room.seats[winner]?.name} oyunu aldı`}{' '}
        <span className="num">+{points}</span>
      </h2>
      {reason === 'drop' && <p className="muted">Katlama kabul edilmedi.</p>}
      {reason === 'resign' && <p className="muted">{room.seats[other(winner)]?.name} pes etti.</p>}
      <ScoreLine room={room} shown={shown} />
      <div className="result-actions">
        {mine && (
          <Button variant="primary" size="lg" disabled={mine.ready} onClick={() => table.ready()}>
            {mine.ready ? 'Rakip bekleniyor' : 'Devam'}
          </Button>
        )}
        <Button variant="ghost" onClick={onHide}>
          Tahtaya bak
        </Button>
      </div>
      <p className="muted">
        {paused ? (
          'Oyuncular dönünce sonraki oyun başlar.'
        ) : (
          <>
            Sonraki oyun <span className="num">{left}</span> sn içinde
          </>
        )}
      </p>
    </section>
  );
}

function ScoreLine({ room, shown }: { room: RoomView; shown: MatchView }) {
  return (
    <div className="score-line">
      {([0, 1] as const).map((side) => (
        <div key={side}>
          <Avatar id={room.seats[side]?.avatar ?? 'ghost'} size={44} />
          <strong className="num">{shown.score[side]}</strong>
          <span>{room.seats[side]?.name}</span>
        </div>
      ))}
      {shown.target > 1 && <small>{shown.target} puana giden maç</small>}
    </div>
  );
}

const REASONS: Partial<Record<EndReason, (loser: string) => string>> = {
  resign: (loser) => `${loser} pes etti.`,
  drop: () => 'Katlama kabul edilmedi.',
  timeout: (loser) => `${loser} üç kez süresini doldurdu.`,
  left: (loser) => `${loser} masayı terk etti.`,
};

function MatchResultCard({ room, shown, winner, onHide }: CardProps & { winner: Side }) {
  const seat = useSeat();
  const loser = other(winner);
  const names: [string, string] = [room.seats[0]?.name ?? 'Rakip', room.seats[1]?.name ?? 'Rakip'];
  const mars = shown.games.filter((g) => g.result.winner === winner && g.result.kind !== 'single').length;
  const reason = shown.endReason && REASONS[shown.endReason]?.(names[loser]);
  const me = seat === null ? null : room.seats[seat];
  const rival = seat === null ? null : room.seats[other(seat)];
  const over = room.status === 'finished';
  return (
    <section className="result" data-won={seat === null ? undefined : winner === seat} aria-live="polite">
      <h2>
        {seat === winner ? 'Maç senin!' : seat === null ? `${names[winner]} kazandı` : 'Bu maç onun oldu'}
      </h2>
      {(reason || mars > 0) && (
        <p className="muted">
          {reason} {mars > 0 && `${names[winner]} ${mars === 1 ? 'bir' : mars} mars yaptı.`}
        </p>
      )}
      <ScoreLine room={room} shown={shown} />
      {shown.ratingChange && (
        <dl className="rating-change">
          {([0, 1] as const).map((side) => (
            <div key={side}>
              <dt>{names[side]}</dt>
              <dd className="num" data-up={shown.ratingChange![side] >= 0}>
                {signed(shown.ratingChange![side])} puan
              </dd>
            </div>
          ))}
        </dl>
      )}
      <StatsTable stats={shown.stats} names={names} />
      <div className="result-actions">
        {me && rival && over && (
          <Button variant="primary" size="lg" disabled={me.ready} onClick={() => table.ready()}>
            {me.ready ? 'Cevap bekleniyor' : rival.ready && !rival.bot ? 'Rövanşı kabul et' : 'Rövanş'}
          </Button>
        )}
        {shown.games.length > 0 && (
          <Link href={`/tekrar/${shown.id}`} className="btn">
            Tekrarını izle
          </Link>
        )}
        <Button variant="ghost" onClick={onHide}>
          Tahtaya bak
        </Button>
      </div>
      {rival?.ready && !rival.bot && !me?.ready && <p className="your-turn">{rival.name} rövanş istiyor</p>}
      {me && !rival && <p className="muted">Rakibin masadan kalktı.</p>}
    </section>
  );
}

const STAT_ROWS: { label: string; value(s: DiceStats): string }[] = [
  { label: 'Atılan zar', value: (s) => String(s.rolls) },
  {
    label: 'El başına yol',
    value: (s) => (s.rolls ? (s.pips / s.rolls).toLocaleString('tr-TR', { maximumFractionDigits: 1 }) : '–'),
  },
  { label: 'Çift', value: (s) => String(s.doubles) },
  { label: 'Düşeş', value: (s) => String(s.sixes) },
  { label: 'Kırdığı pul', value: (s) => String(s.hits) },
  { label: 'Gele', value: (s) => String(s.passes) },
];

export function StatsTable({ stats, names }: { stats: [DiceStats, DiceStats]; names: [string, string] }) {
  return (
    <table className="stats">
      <thead>
        <tr>
          <th scope="col">
            <span className="disc" data-side={0} /> {names[0]}
          </th>
          <td />
          <th scope="col">
            {names[1]} <span className="disc" data-side={1} />
          </th>
        </tr>
      </thead>
      <tbody>
        {STAT_ROWS.map(({ label, value }) => (
          <tr key={label}>
            <td className="num">{value(stats[0])}</td>
            <th scope="row">{label}</th>
            <td className="num">{value(stats[1])}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
