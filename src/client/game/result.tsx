import { ChevronUp } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'wouter';
import { other, type Side } from '../../shared/engine';
import type { EndReason } from '../../shared/game';
import type { DiceStats, MatchView, PublicUser, RoomView } from '../../shared/protocol';
import { useApp } from '../state/app';
import { useServerClock } from '../ui/hooks';
import { Avatar, Button } from '../ui/kit';
import { type Final, table, useSeat, useTable } from './table';

const signed = (n: number): string =>
  `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toLocaleString('tr-TR', { maximumFractionDigits: 1 })}`;

/** Oyun ya da maç bitince açılan sonuç kartı; küçültülüp tahtaya bakılabilir. */
export function Result() {
  const room = useTable((s) => s.room);
  const shown = useTable((s) => s.shown);
  const final = useTable((s) => s.final);
  const [hidden, setHidden] = useState('');
  if (!room || room.status === 'starting') return null;
  const match = final?.match ?? shown;
  if (!match?.game.result || (match.winner !== null && !final)) return null;
  const key = `${match.id}:${match.game.no}:${match.winner}`;
  if (hidden === key)
    return (
      <Button className="btn result-peek" onClick={() => setHidden('')}>
        <ChevronUp size={18} aria-hidden="true" /> Sonucu göster
      </Button>
    );
  const minimize = () => setHidden(key);
  return final ? (
    <MatchResultCard room={room} final={final} onHide={minimize} />
  ) : (
    <GameResultCard room={room} shown={match} onHide={minimize} />
  );
}

function GameResultCard({ room, shown, onHide }: { room: RoomView; shown: MatchView; onHide(): void }) {
  const seat = useSeat();
  const nextAt = useTable((s) => s.match?.nextGameAt ?? null);
  const paused = useTable((s) => s.match?.paused ?? false);
  const left = Math.max(0, Math.ceil(((nextAt ?? 0) - useServerClock(nextAt !== null)) / 1000));
  const { cube } = shown.game;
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
      {cube > 1 && (
        <p className="muted">
          Küp {cube} olduğu için puan {cube} ile çarpıldı.
        </p>
      )}
      <ScoreLine players={room.seats} shown={shown} />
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

function ScoreLine({
  players,
  shown,
}: {
  players: readonly [PublicUser | null, PublicUser | null];
  shown: MatchView;
}) {
  const change = shown.winner === null ? null : shown.ratingChange;
  return (
    <div className="score-line">
      {([0, 1] as const).map((side) => (
        <div key={side}>
          <Avatar id={players[side]?.avatar ?? 'ghost'} size={44} />
          <strong className="num">{shown.score[side]}</strong>
          <span>{players[side]?.name}</span>
          {change && (
            <span className="rating-change num" data-up={change[side] >= 0}>
              {signed(change[side])} puan
            </span>
          )}
        </div>
      ))}
      {shown.target > 1 && <small>{shown.target} puana giden maç</small>}
    </div>
  );
}

const REASONS: Partial<Record<EndReason, (loser: string) => string>> = {
  resign: (loser) => `${loser} pes etti.`,
  drop: () => 'Katlama kabul edilmedi.',
  timeout: (quitter) => `${quitter} üç kez süresini doldurdu.`,
  left: (quitter) => `${quitter} masayı terk etti.`,
};

function MatchResultCard({ room, final, onHide }: { room: RoomView; final: Final; onHide(): void }) {
  const myId = useApp((s) => s.me?.id);
  const { match, players } = final;
  const winner = match.winner!;
  const loser = other(winner);
  const names: [string, string] = [players[0].name, players[1].name];
  const mars = match.games.filter((g) => g.result.winner === winner && g.result.kind !== 'single').length;
  const side = players[0].id === myId ? 0 : players[1].id === myId ? 1 : null;
  const counts = match.score[winner] > 0;
  let title = `${names[winner]} kazandı`;
  if (!counts) title = 'Maç sayılmadı';
  else if (side !== null) title = winner === side ? 'Maç senin!' : 'Bu maç onun oldu';
  const reason =
    counts && match.quitter === winner
      ? 'Maç yarım kaldı, önde olan kazandı.'
      : match.endReason && REASONS[match.endReason]?.(names[match.quitter ?? loser]);
  // Kart kapanana kadar oyunculardan biri kalkmış, yerine başkası oturmuş olabilir.
  const seated = (side: Side) => (room.seats[side]?.id === players[side].id ? room.seats[side] : null);
  const me = side === null ? null : seated(side);
  const rival = side === null ? null : seated(other(side));
  const canRematch = me !== null && rival !== null && room.status === 'finished';
  return (
    <section
      className="result"
      data-won={counts && side !== null ? winner === side : undefined}
      aria-live="polite"
    >
      <h2>{title}</h2>
      {(reason || mars > 0) && (
        <p className="muted">
          {reason} {mars > 0 && `${names[winner]} ${mars === 1 ? 'bir' : mars} mars yaptı.`}
        </p>
      )}
      <ScoreLine players={players} shown={match} />
      <StatsTable stats={match.stats} names={names} headless />
      {rival?.ready && !rival.bot && !me?.ready && <p className="your-turn">{rival.name} rövanş istiyor</p>}
      {me && !rival && <p className="muted">{names[other(side!)]} masadan kalktı.</p>}
      <div className="result-actions">
        {canRematch && (
          <Button variant="primary" size="lg" disabled={me.ready} onClick={() => table.ready()}>
            {me.ready ? 'Cevap bekleniyor' : rival.ready && !rival.bot ? 'Rövanşı kabul et' : 'Rövanş'}
          </Button>
        )}
        {me && !rival && (
          <Button variant="primary" size="lg" onClick={() => table.closeFinal()}>
            Yeni rakip çağır
          </Button>
        )}
        {match.games.length > 0 && !players.some((p) => p.bot) && (
          <Link href={`/tekrar/${match.id}`} className="btn">
            Tekrarını izle
          </Link>
        )}
        {side === null && room.status === 'waiting' ? (
          <Button variant="ghost" onClick={() => table.closeFinal()}>
            Kapat
          </Button>
        ) : (
          <Button variant="ghost" onClick={onHide}>
            Tahtaya bak
          </Button>
        )}
      </div>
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

export function StatsTable({
  stats,
  names,
  headless = false,
}: {
  stats: [DiceStats, DiceStats];
  names: [string, string];
  /** İsimler tablonun hemen üstünde zaten yazıyorsa başlık yalnızca ekran okuyucuya kalır. */
  headless?: boolean;
}) {
  return (
    <table className="stats">
      <thead className={headless ? 'visually-hidden' : undefined}>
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
