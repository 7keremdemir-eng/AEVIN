import { ArrowLeft, FlipVertical2, Link2, Pause, Play, StepBack, StepForward } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'wouter';
import { at, OFF, other, pipCount, type Side } from '../../shared/engine';
import { WIN_LABELS } from '../../shared/game';
import type { Replay } from '../../shared/protocol';
import { fetchReplay } from '../client';
import { BoardView } from '../game/board-view';
import { LogLine } from '../game/panel';
import { bottomOf, Replayer } from '../game/replayer';
import { useApp } from '../state/app';
import { ago, useQuery, useTitle } from '../ui/hooks';
import { Avatar, Button, IconButton, Tabs } from '../ui/kit';
import { shareLink } from '../ui/share';

export default function ReplayPage({ id }: { id: string }) {
  const online = useApp((s) => s.status === 'online');
  const query = useQuery(id, () => fetchReplay(id), online);
  if (query.state === 'ready') return <ReplayTable replay={query.data} />;
  return (
    <main className="page closed">
      <h1>{query.state === 'loading' ? 'Kayıt açılıyor…' : 'Kayıt bulunamadı'}</h1>
      {query.state === 'failed' && <p className="muted">{query.error}</p>}
      <Link href="/" className="btn">
        Lobiye git
      </Link>
    </main>
  );
}

const SPEEDS = [1, 2, 4];

function ReplayTable({ replay }: { replay: Replay }) {
  const stage = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const player = useMemo(() => new Replayer(replay), [replay]);
  const { game, turn, playing, speed } = player.store();
  const me = useApp((s) => s.me?.id);
  const [turned, setTurned] = useState(false);
  const home = bottomOf(replay, me);
  const bottom = turned ? other(home) : home;
  const { match, games } = replay;
  const [a, b] = match.players;
  const current = games[game];
  const position = player.positionAt(game, turn);
  useTitle(`${a.name} – ${b.name} · Tekrar`);

  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement).closest('input, button, a')) return;
      if (event.key === 'ArrowRight') void player.next();
      else if (event.key === 'ArrowLeft') player.previous();
      else if (event.key === ' ') player.toggle();
      else return;
      event.preventDefault();
    };
    addEventListener('keydown', press);
    return () => removeEventListener('keydown', press);
  }, [player]);

  // Oynanan el listede hep görünür kalsın.
  useEffect(() => {
    list.current?.children[Math.max(0, turn - 1)]?.scrollIntoView({ block: 'nearest' });
  }, [turn]);

  const seat = (side: Side, place: 'rival' | 'me') => {
    const user = match.players[side];
    const off = at(position.board, side, OFF);
    return (
      <section className="player" data-place={place} data-active={current?.log[turn - 1]?.s === side}>
        <span className="player-avatar">
          <Avatar id={user.avatar} size={48} />
          <span className="disc" data-side={side} />
        </span>
        <div className="player-id">
          <strong>{user.name}</strong>
          <small>{match.winner === side ? 'Maçı kazandı' : ''}</small>
        </div>
        <p className="player-pips">
          <span className="num">{pipCount(position.board, side)}</span>
          <small>{off > 0 ? `${off}/15 toplandı` : 'kalan yol'}</small>
        </p>
        <output className="player-score num">{position.score[side]}</output>
      </section>
    );
  };

  return (
    <main className="room">
      <BoardView stage={stage} bottom={bottom} controller={player} />
      <header className="room-top">
        <Link href="/" className="icon-btn" aria-label="Lobiye dön">
          <ArrowLeft size={22} />
        </Link>
        <h1>
          Tekrar <small>{ago(match.endedAt)} oynandı</small>
        </h1>
        <IconButton label="Diğer taraftan bak" onClick={() => setTurned(!turned)}>
          <FlipVertical2 size={21} />
        </IconButton>
        <IconButton
          label="Tekrar linkini paylaş"
          onClick={() => shareLink(location.href, `${a.name} – ${b.name} tavla maçının tekrarı`)}
        >
          <Link2 size={21} />
        </IconButton>
      </header>
      {seat(other(bottom), 'rival')}
      <div ref={stage} className="stage" />
      {seat(bottom, 'me')}
      <div className="dock replay-dock">
        <input
          type="range"
          min={0}
          max={current?.log.length ?? 0}
          value={turn}
          aria-label="Oyundaki el"
          onChange={(event) => player.seek(game, event.target.valueAsNumber)}
        />
        <IconButton label="Önceki el" onClick={() => player.previous()} disabled={game === 0 && turn === 0}>
          <StepBack size={22} />
        </IconButton>
        <IconButton label={playing ? 'Durdur' : 'Oynat'} onClick={() => player.toggle()}>
          {playing ? <Pause size={24} /> : <Play size={24} />}
        </IconButton>
        <IconButton label="Sonraki el" onClick={() => void player.next()}>
          <StepForward size={22} />
        </IconButton>
        <span className="muted num">
          {turn}/{current?.log.length}. el
        </span>
        <Button
          size="sm"
          variant="ghost"
          className="btn dock-end"
          title="Oynatma hızı"
          onClick={() => player.setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!)}
        >
          <span className="num">{speed}×</span>
        </Button>
      </div>
      <div className="panel-slot">
        <section className="panel" aria-label="Hamleler">
          <Tabs
            label="Oyunlar"
            value={String(game)}
            options={games.map((g, i) => ({ value: String(i), label: `${g.no}. oyun` }))}
            onChange={(next) => player.seek(Number(next), 0)}
          />
          <ol ref={list} className="log">
            {current?.log.map((entry, i) => (
              <li key={i} data-current={i === turn - 1}>
                <button type="button" onClick={() => player.seek(game, i + 1)}>
                  <LogLine entry={entry} no={i + 1} />
                </button>
              </li>
            ))}
          </ol>
          {current && (
            <p className="muted replay-result">
              {match.players[current.result.winner].name}:{' '}
              {WIN_LABELS[current.result.kind].toLocaleLowerCase('tr')},{' '}
              <span className="num">{current.result.points}</span> puan
            </p>
          )}
        </section>
      </div>
    </main>
  );
}
