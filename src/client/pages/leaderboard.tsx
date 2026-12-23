import { useState } from 'react';
import { Link } from 'wouter';
import type { LeaderRow, Period } from '../../shared/protocol';
import { PLACEMENT_MATCHES, RANKS, rankOf } from '../../shared/rating';
import { fetchLeaders } from '../client';
import { useApp } from '../state/app';
import { useQuery, useTitle } from '../ui/hooks';
import { Avatar, Tabs } from '../ui/kit';
import { PERIODS } from './lobby';

const signed = (n: number) => `${n > 0 ? '+' : ''}${n.toLocaleString('tr-TR', { maximumFractionDigits: 1 })}`;

export default function LeaderboardPage() {
  const [period, setPeriod] = useState<Period>('all');
  const online = useApp((s) => s.status === 'online');
  const me = useApp((s) => s.me?.id);
  const query = useQuery(period, () => fetchLeaders(period), online);
  useTitle('Skor tablosu · Tavla');
  return (
    <main className="page leaderboard">
      <h1>Skor tablosu</h1>
      <div>
        <Tabs label="Dönem" value={period} options={PERIODS} onChange={(next) => setPeriod(next)} />
        {query.state === 'loading' && <p className="empty">Yükleniyor…</p>}
        {query.state === 'failed' && <p className="empty">{query.error}</p>}
        {query.state === 'ready' && query.data.length === 0 && (
          <p className="empty">Bu dönemde puanlı maç bitmedi. İlk maçı bitiren tepeye yazılır.</p>
        )}
        {query.state === 'ready' && query.data.length > 0 && (
          <Board rows={query.data} period={period} me={me} />
        )}
      </div>
      <Explainer />
    </main>
  );
}

function Board({ rows, period, me }: { rows: LeaderRow[]; period: Period; me: string | undefined }) {
  const all = period === 'all';
  return (
    <div className="table-scroll">
      <table className="leaders">
        <thead>
          <tr>
            <th scope="col">Sıra</th>
            <th scope="col">Oyuncu</th>
            <th scope="col">
              {all ? (
                'Puan'
              ) : (
                <>
                  <span className="wide">Kazandığı </span>puan
                </>
              )}
            </th>
            <th scope="col" className="narrow">
              G – M
            </th>
            <th scope="col">Galibiyet</th>
            <th scope="col">Mağlubiyet</th>
            <th scope="col">Mars</th>
            <th scope="col">{all ? 'Seri' : 'Güncel puan'}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={row.id} data-me={row.id === me}>
              <td className="num place" data-top={i < 3}>
                {i + 1}
              </td>
              <th scope="row">
                <Link href={`/oyuncu/${row.id}`}>
                  <Avatar id={row.avatar} size={34} />
                  <span>
                    <span className="person-name">{row.name}</span>
                    <small>{rankOf(row.rating, row.matches)}</small>
                  </span>
                </Link>
              </th>
              <td className="num strong">{all ? row.rating : signed(row.change)}</td>
              <td className="num narrow">
                {row.wins} – {row.losses}
              </td>
              <td className="num">{row.wins}</td>
              <td className="num">{row.losses}</td>
              <td className="num">{row.gammons}</td>
              <td className="num">{all ? streakText(row.streak) : row.rating}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const streakText = (streak: number) =>
  streak === 0 ? '–' : streak > 0 ? `${streak} galibiyet` : `${-streak} mağlubiyet`;

function Explainer() {
  return (
    <section className="explainer">
      <h2>Puan nasıl hesaplanır?</h2>
      <p>
        Herkes 1500 puanla başlar. Senden güçlü birini yenersen çok, zayıf birini yenersen az puan alırsın.
        Tavlada şansın payı büyük olduğu için kısa maçın puanı küçük, uzun maçınki büyüktür. Dostluk ve bot
        maçları tabloya işlemez.
      </p>
      <p>Yarım kalan maçı önde olan kazanır, puanı da oynandığı kadar olur.</p>
      <h3>Unvanlar</h3>
      <ul className="ranks">
        {RANKS.map(({ name, min }, i) => (
          <li key={name}>
            <strong>{name}</strong>
            <span className="num">{i === 0 ? `${RANKS[1]!.min} altı` : `${min}+`}</span>
          </li>
        ))}
      </ul>
      <p className="muted">İlk {PLACEMENT_MATCHES} puanlı maçın bitene kadar unvanın “Yeni” görünür.</p>
    </section>
  );
}
