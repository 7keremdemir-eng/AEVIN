import { type PointerEvent, useEffect, useState } from 'react';
import { Link } from 'wouter';
import { other } from '../../shared/engine';
import type { MatchRow, Presence, Profile } from '../../shared/protocol';
import { rankOf } from '../../shared/rating';
import { openSettings } from '../app';
import { fetchProfile, watchLobby } from '../client';
import { useApp } from '../state/app';
import { ago, useQuery, useTitle, useWidth } from '../ui/hooks';
import { Avatar, Button, Person } from '../ui/kit';
import { challenge, useGoToTable } from '../ui/play';

const number = (value: number, digits = 1) =>
  value.toLocaleString('tr-TR', { maximumFractionDigits: digits });
const percent = (part: number, whole: number) => (whole > 0 ? `%${number((part / whole) * 100)}` : '–');
const signed = (value: number) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${number(Math.abs(value))}`;

export default function ProfilePage({ id }: { id: string }) {
  const online = useApp((s) => s.status === 'online');
  const me = useApp((s) => s.me);
  // Kendi adım ya da puanım değişince sayfa da tazelensin.
  const version = me?.id === id ? `${me.name}${me.avatar}${me.matches}` : '';
  const query = useQuery(`${id}${version}`, () => fetchProfile(id), online);
  useTitle(query.state === 'ready' ? `${query.data.user.name} · Tavla` : 'Oyuncu · Tavla');
  if (query.state === 'loading') return <main className="page empty">Yükleniyor…</main>;
  if (query.state === 'failed')
    return (
      <main className="page">
        <h1>Oyuncu bulunamadı</h1>
        <p className="muted">{query.error}</p>
      </main>
    );
  const profile = query.data;
  const { user } = profile;
  return (
    <main className="page profile">
      <header>
        <Avatar id={user.avatar} size={92} />
        <div>
          <h1>{user.name}</h1>
          <p className="muted">
            {rankOf(user.rating, user.matches)}
            {profile.position !== null && (
              <>
                , sıralamada <span className="num">{profile.position}.</span>
              </>
            )}
          </p>
        </div>
        <p className="profile-rating">
          <strong className="num">{user.rating}</strong> <span className="muted">puan</span>
        </p>
        {me?.id === id ? <Button onClick={openSettings}>Düzenle</Button> : <Contact id={id} />}
      </header>
      {user.matches === 0 ? (
        <p className="empty">Henüz puanlı maçı yok. İlk maçtan sonra karnesi burada görünür.</p>
      ) : (
        <Summary profile={profile} />
      )}
      <div className="profile-main">
        {profile.history.length > 1 && <RatingChart history={profile.history} />}
        {profile.matches.length > 0 && <Matches rows={profile.matches} id={id} />}
      </div>
      {user.matches > 0 && (
        <div className="profile-side">
          <DiceReport dice={profile.dice} />
          <Rivals profile={profile} />
        </div>
      )}
    </main>
  );
}

const WHERE: Record<Presence, string> = {
  lobby: 'Lobide',
  waiting: 'Rakip bekliyor',
  playing: 'Şu an oynuyor',
  watching: 'Maç izliyor',
};

/** Oyuncu şu an çevrimiçiyse nerede olduğunu ve yanına gitme düğmesini gösterir. */
function Contact({ id }: { id: string }) {
  useEffect(watchLobby, []);
  const go = useGoToTable();
  const user = useApp((s) => s.lobby?.online.find((u) => u.id === id));
  if (!user) return null;
  return (
    <div className="contact">
      <span className="muted">
        <span className="live-dot" /> {WHERE[user.presence]}
      </span>
      {user.presence === 'lobby' && (
        <Button variant="primary" onClick={() => go(() => challenge(id))}>
          Tavlaya çağır
        </Button>
      )}
      {user.room && user.presence !== 'lobby' && (
        <Link href={`/oda/${user.room}`} className="btn">
          {user.presence === 'waiting' ? 'Masasına git' : 'Maçını izle'}
        </Link>
      )}
    </div>
  );
}

function Summary({ profile }: { profile: Profile }) {
  const { wins, losses, gammonsWon, streak, bestStreak, bestRating } = profile;
  const facts = [
    { label: 'Maç', value: `${wins} – ${losses}`, note: `${percent(wins, wins + losses)} galibiyet` },
    { label: 'Mars', value: String(gammonsWon), note: `${profile.gammonsLost} kez mars oldu` },
    {
      label: 'Seri',
      value: String(Math.abs(streak)),
      note: `${streak >= 0 ? 'galibiyet' : 'mağlubiyet'}, en iyisi ${bestStreak}`,
    },
    { label: 'En yüksek puan', value: String(bestRating), note: rankOf(bestRating, profile.user.matches) },
  ];
  return (
    <dl className="facts">
      {facts.map(({ label, value, note }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>
            <strong className="num">{value}</strong>
            <small>{note}</small>
          </dd>
        </div>
      ))}
    </dl>
  );
}

// ------------------------------------------------------------- puan grafiği

const CHART = { height: 210, left: 46, right: 48, top: 14, bottom: 26 };

/** Eksende yuvarlak sayılar: 1480, 1500, 1520… */
function ticksOf(min: number, max: number): number[] {
  const step = [5, 10, 20, 50, 100, 200, 500].find((s) => (max - min) / s <= 4) ?? 1000;
  const first = Math.floor(min / step) * step;
  const ticks: number[] = [];
  for (let t = first; ticks.length < 2 || ticks.at(-1)! < max; t += step) ticks.push(t);
  return ticks;
}

function RatingChart({ history }: { history: Profile['history'] }) {
  const [active, setActive] = useState<number | null>(null);
  const [plot, width] = useWidth<HTMLDivElement>();
  const { height, left, right, top, bottom } = CHART;
  const ratings = history.map((point) => point.rating);
  const ticks = ticksOf(Math.min(...ratings), Math.max(...ratings));
  const [low, high] = [ticks[0]!, ticks.at(-1)!];
  const x = (i: number) => left + (i / (history.length - 1)) * (width - left - right);
  const y = (rating: number) => top + (1 - (rating - low) / (high - low)) * (height - top - bottom);
  const line = history
    .map((point, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(point.rating).toFixed(1)}`)
    .join('');
  const last = history.length - 1;
  const shown = active ?? last;
  const point = history[shown]!;
  const day = (at: number) => new Date(at).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });

  const track = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const at = (event.clientX - box.left - left) / (width - left - right);
    setActive(Math.max(0, Math.min(last, Math.round(at * last))));
  };

  return (
    <section className="chart" aria-labelledby="chart-title">
      <h2 id="chart-title">Puan geçmişi</h2>
      <p className="muted">Son {history.length} puanlı maç</p>
      <div ref={plot} className="chart-plot" style={{ height }}>
        {width > 0 && (
          <svg
            width={width}
            height={height}
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            aria-label={`Puan ${Math.round(ratings[0]!)} ile başlayıp ${Math.round(ratings[last]!)} oldu.`}
            onPointerMove={track}
            onPointerDown={track}
            onPointerLeave={() => setActive(null)}
          >
            {ticks.map((tick) => (
              <g key={tick}>
                <line x1={left} x2={width - right} y1={y(tick)} y2={y(tick)} className="chart-grid" />
                <text x={left - 10} y={y(tick) + 4} textAnchor="end" className="chart-text">
                  {tick}
                </text>
              </g>
            ))}
            <text x={left} y={height - 4} className="chart-text">
              {day(history[0]!.at)}
            </text>
            <text x={width - right} y={height - 4} textAnchor="end" className="chart-text">
              {day(history[last]!.at)}
            </text>
            <path d={`${line}L${x(last)} ${y(low)}L${x(0)} ${y(low)}Z`} className="chart-area" />
            <path d={line} className="chart-line" />
            {active !== null && (
              <line x1={x(active)} x2={x(active)} y1={top} y2={y(low)} className="chart-cross" />
            )}
            <circle cx={x(shown)} cy={y(point.rating)} r={5} className="chart-dot" />
            {active === null && (
              <text x={x(last) + 11} y={y(point.rating) + 5} className="chart-end">
                {Math.round(point.rating)}
              </text>
            )}
          </svg>
        )}
        {active !== null && (
          <div className="chart-tip" style={{ left: x(active) }} data-flip={x(active) > width - 160}>
            <strong className="num">{Math.round(point.rating)}</strong>
            {active > 0 && <span className="num"> {signed(point.rating - history[active - 1]!.rating)}</span>}
            <small>{day(point.at)}</small>
          </div>
        )}
      </div>
      <details>
        <summary>Tablo olarak göster</summary>
        <table className="chart-table">
          <thead>
            <tr>
              <th scope="col">Tarih</th>
              <th scope="col">Puan</th>
            </tr>
          </thead>
          <tbody>
            {history.toReversed().map(({ at, rating }, i) => (
              <tr key={i}>
                <td>{day(at)}</td>
                <td className="num">{Math.round(rating)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}

// ------------------------------------------------------------- zar karnesi

/** "Zar tutuyorsun" tartışmasını bitiren tablo: gerçekleşen ile beklenen yan yana. */
function DiceReport({ dice }: { dice: Profile['dice'] }) {
  const { rolls, pips, doubles, sixes } = dice;
  const rows = [
    { label: 'El başına yol', got: rolls ? number(pips / rolls, 2) : '–', fair: '8,17' },
    { label: 'Çift', got: percent(doubles, rolls), fair: '%16,7' },
    { label: 'Düşeş', got: percent(sixes, rolls), fair: '%2,8' },
  ];
  return (
    <section>
      <h2>Zar karnesi</h2>
      <p className="muted">
        <span className="num">{rolls.toLocaleString('tr-TR')}</span> atış
      </p>
      <table className="dice-report">
        <thead>
          <tr>
            <td />
            <th scope="col">Attığı</th>
            <th scope="col">Beklenen</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ label, got, fair }) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              <td className="num">{got}</td>
              <td className="num muted">{fair}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Rivals({ profile }: { profile: Profile }) {
  if (profile.rivals.length === 0) return null;
  return (
    <section>
      <h2>Rakipleri</h2>
      <p className="muted">Galibiyet – mağlubiyet</p>
      <ul className="rivals">
        {profile.rivals.map(({ user, wins, losses }) => (
          <li key={user.id}>
            <Link href={`/oyuncu/${user.id}`}>
              <Person user={user} size={34} />
            </Link>
            <strong className="num">
              {wins} – {losses}
            </strong>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Matches({ rows, id }: { rows: MatchRow[]; id: string }) {
  return (
    <section>
      <h2>Son maçları</h2>
      <ul className="match-list">
        {rows.map((row) => {
          const side = row.players[0].id === id ? 0 : 1;
          const rival = row.players[other(side)];
          const won = row.winner === side;
          return (
            <li key={row.id}>
              <span className="match-result" data-won={won}>
                {won ? 'Kazandı' : 'Kaybetti'}
              </span>
              <strong className="num">
                {row.score[side]} – {row.score[other(side)]}
              </strong>
              <Person user={rival} size={30} detail={ago(row.endedAt)} />
              <span className="num match-change">
                {row.ratingChange ? signed(row.ratingChange[side]) : 'Dostluk'}
              </span>
              {row.hasReplay ? (
                <Link href={`/tekrar/${row.id}`} className="btn" data-size="sm">
                  İzle
                </Link>
              ) : (
                <span />
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
