import { Eye, Lock, Swords } from 'lucide-react';
import { type FormEvent, lazy, Suspense, useEffect, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { describeOptions } from '../../shared/options';
import type { OnlineUser, Period, Presence, PublicUser, RoomSummary } from '../../shared/protocol';
import { asset } from '../base';
import { fetchLeaders, quickMatch, sayInLobby, watchLobby } from '../client';
import { useApp } from '../state/app';
import { ChatInput, ChatList } from '../ui/chat';
import { ago, useQuery, useTitle } from '../ui/hooks';
import { ensureMe } from '../ui/identity';
import { Avatar, Button, Person, Rank, Tabs } from '../ui/kit';
import { MiniBoard } from '../ui/mini-board';
import { challenge, useGoToTable } from '../ui/play';

const CreateRoomDialog = lazy(() =>
  import('../ui/create-room').then((m) => ({ default: m.CreateRoomDialog })),
);
const BotDialog = lazy(() => import('../ui/create-room').then((m) => ({ default: m.BotDialog })));

export function LobbyPage() {
  const [dialog, setDialog] = useState<'create' | 'bot' | null>(null);
  const activeRoom = useApp((s) => s.activeRoom);
  useEffect(watchLobby, []);
  useTitle('Tavla · Arkadaşlarınla canlı oyna');

  return (
    <main className="lobby">
      <Hero onCreate={() => setDialog('create')} onBot={() => setDialog('bot')} />
      {activeRoom && (
        <Link href={`/oda/${activeRoom}`} className="resume">
          <span className="live-dot" />
          <span>Masan seni bekliyor</span>
          <strong>Oyuna dön</strong>
        </Link>
      )}
      <div className="lobby-main">
        <LiveGames onCreate={() => setDialog('create')} />
        <WaitingRooms />
        <RecentMatches />
      </div>
      <aside className="lobby-side">
        <LeadersCard />
        <OnlineCard />
        <LobbyChat />
      </aside>
      <Suspense>
        {dialog === 'create' && <CreateRoomDialog onClose={() => setDialog(null)} />}
        {dialog === 'bot' && <BotDialog onClose={() => setDialog(null)} />}
      </Suspense>
    </main>
  );
}

function Hero({ onCreate, onBot }: { onCreate(): void; onBot(): void }) {
  const go = useGoToTable();
  const [, navigate] = useLocation();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const quick = async () => {
    setBusy(true);
    await go(quickMatch);
    setBusy(false);
  };
  const join = (event: FormEvent) => {
    event.preventDefault();
    // Kod yerine linkin tamamı da yapıştırılabilir.
    const found = /oda\/([a-z0-9]+)/i.exec(code)?.[1] ?? code.replace(/[^a-z0-9]/gi, '');
    if (found) navigate(`/oda/${found.toUpperCase()}`);
  };

  return (
    <section className="hero">
      <img
        className="hero-board"
        src={asset('hero.webp')}
        alt=""
        width={1600}
        height={1000}
        fetchPriority="high"
      />
      <div className="hero-text">
        <h1>Tavlayı aç, arkadaşını çağır.</h1>
        <p>Oda kur, linki gönder. Arkadaşın dokunduğu an masadasınız; üyelik yok, indirme yok.</p>
        <div className="hero-actions">
          <Button variant="primary" size="lg" onClick={onCreate}>
            Oda kur
          </Button>
          <Button size="lg" onClick={quick} busy={busy}>
            Hemen oyna
          </Button>
          <Button size="lg" onClick={onBot}>
            Bota karşı
          </Button>
        </div>
        <form className="join" onSubmit={join}>
          <label htmlFor="join-code">Oda kodun mu var?</label>
          <div>
            <input
              id="join-code"
              className="input"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              placeholder="K7QX3P"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              enterKeyHint="go"
            />
            <Button type="submit" disabled={code.trim().length < 4}>
              Katıl
            </Button>
          </div>
        </form>
      </div>
    </section>
  );
}

function LiveGames({ onCreate }: { onCreate(): void }) {
  const rooms = useApp((s) => s.lobby?.rooms);
  const live = (rooms ?? [])
    .filter((room) => room.status === 'playing' || room.status === 'starting')
    .sort((a, b) => b.watchers - a.watchers || b.createdAt - a.createdAt);
  return (
    <section aria-labelledby="live-title">
      <header className="section-head">
        <h2 id="live-title">Canlı oyunlar</h2>
        {live.length > 0 && (
          <span className="count">
            <span className="live-dot" />
            <span>
              <span className="num">{live.length}</span> masa
            </span>
          </span>
        )}
      </header>
      {rooms && live.length === 0 && (
        <div className="empty-live">
          <MiniBoard board={null} />
          <div>
            <p>Şu an oynanan maç yok. İlk masayı sen kur; maç başlayınca herkes buradan izler.</p>
            <Button onClick={onCreate}>Oda kur</Button>
          </div>
        </div>
      )}
      <ul className="live-grid">
        {live.map((room) => (
          <LiveCard key={room.code} room={room} />
        ))}
      </ul>
    </section>
  );
}

function LiveCard({ room }: { room: RoomSummary }) {
  const [a, b] = room.seats;
  return (
    <li>
      <Link
        href={`/oda/${room.code}`}
        className="live-card"
        aria-label={`${a?.name} – ${b?.name} maçını izle`}
      >
        <MiniBoard board={room.board} dice={room.dice} turn={room.turn} />
        <div className="live-score">
          {([0, 1] as const).map((side) => {
            const seat = room.seats[side];
            return (
              seat && (
                <div key={side} data-turn={room.turn === side}>
                  <Avatar id={seat.avatar} size={26} />
                  <span>{seat.name}</span>
                  <strong className="num">{room.score[side]}</strong>
                </div>
              )
            );
          })}
        </div>
        <p className="live-meta">
          <span>{room.options.target === 1 ? 'Tek oyun' : `${room.options.target} puanlık`}</span>
          {room.watchers > 0 && (
            <span>
              <Eye size={15} aria-hidden="true" /> <span className="num">{room.watchers}</span> izleyici
            </span>
          )}
        </p>
      </Link>
    </li>
  );
}

function WaitingRooms() {
  const rooms = useApp((s) => s.lobby?.rooms);
  const me = useApp((s) => s.me?.id);
  const waiting = (rooms ?? [])
    .filter(
      (room) => room.status === 'waiting' && room.seats.some((s) => s && !s.bot) && room.seats.includes(null),
    )
    .sort((a, b) => a.createdAt - b.createdAt);
  return (
    <section aria-labelledby="waiting-title">
      <header className="section-head">
        <h2 id="waiting-title">Rakip bekleyen masalar</h2>
      </header>
      {rooms && waiting.length === 0 && (
        <p className="empty">Bekleyen masa yok. “Hemen oyna” dersen masa açılır, ilk gelen karşına oturur.</p>
      )}
      <ul className="room-list">
        {waiting.map((room) => {
          const host = room.seats.find((s) => s) as PublicUser;
          const mine = host.id === me;
          return (
            <li key={room.code}>
              <Person user={host} />
              <span className="room-options">
                {describeOptions(room.options)}
                {!room.options.ranked && ' · Dostluk'}
              </span>
              <Link
                href={`/oda/${room.code}`}
                state={{ sit: !mine }}
                className="btn"
                data-variant={mine ? 'secondary' : 'primary'}
              >
                {mine ? 'Masana dön' : 'Karşısına otur'}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function RecentMatches() {
  const recent = useApp((s) => s.lobby?.recent);
  if (!recent || recent.length === 0) return null;
  return (
    <section aria-labelledby="recent-title">
      <header className="section-head">
        <h2 id="recent-title">Son maçlar</h2>
      </header>
      <ul className="recent-list">
        {recent.slice(0, 8).map(({ id, players, score, winner, endedAt }) => (
          <li key={id}>
            {([0, 1] as const).map((side) => (
              <Link
                key={side}
                href={`/oyuncu/${players[side].id}`}
                className="recent-player"
                data-side={side}
                data-won={winner === side}
              >
                <Avatar id={players[side].avatar} size={28} />
                <span className="person-name">{players[side].name}</span>
              </Link>
            ))}
            <strong className="num">
              {score[0]} – {score[1]}
            </strong>
            <small>{ago(endedAt)}</small>
            <Link href={`/tekrar/${id}`} className="btn" data-size="sm">
              Tekrar
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export const PERIODS: readonly { value: Period; label: string }[] = [
  { value: 'all', label: 'Genel' },
  { value: 'month', label: 'Bu ay' },
  { value: 'week', label: 'Bu hafta' },
];

function LeadersCard() {
  const [period, setPeriod] = useState<Period>('all');
  const online = useApp((s) => s.status === 'online');
  const me = useApp((s) => s.me);
  // Puanım değişince (maç bitti) tablo da tazelensin.
  const query = useQuery(`${period}:${me?.rating}:${me?.matches}`, () => fetchLeaders(period), online);
  return (
    <section className="card" aria-labelledby="leaders-title">
      <header>
        <h2 id="leaders-title">Skor tablosu</h2>
        <Link href="/siralama">Tamamı</Link>
      </header>
      <Tabs label="Dönem" value={period} options={PERIODS} onChange={(next) => setPeriod(next)} />
      {query.state === 'ready' && query.data.length === 0 && (
        <p className="empty">Bu dönemde puanlı maç oynanmadı. İlk sıra boş duruyor.</p>
      )}
      {query.state === 'failed' && <p className="empty">{query.error}</p>}
      {query.state === 'ready' && (
        <ol className="leaders-mini">
          {query.data.slice(0, 8).map((row, i) => (
            <li key={row.id} data-me={row.id === me?.id}>
              <span className="num place" data-top={i < 3}>
                {i + 1}
              </span>
              <Link href={`/oyuncu/${row.id}`}>
                <Avatar id={row.avatar} size={28} />
                <span className="person-name">{row.name}</span>
              </Link>
              <strong className="num">
                {period === 'all'
                  ? row.rating
                  : `${row.change > 0 ? '+' : ''}${row.change.toLocaleString('tr-TR')}`}
              </strong>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

const PRESENCE: Record<Presence, string> = {
  lobby: 'Lobide',
  waiting: 'Rakip bekliyor',
  playing: 'Oynuyor',
  watching: 'Maç izliyor',
};

function OnlineCard() {
  const online = useApp((s) => s.lobby?.online);
  const guests = useApp((s) => s.lobby?.guests ?? 0);
  const others = online ?? [];
  return (
    <section className="card" aria-labelledby="online-title">
      <header>
        <h2 id="online-title">Kıraathanede</h2>
        <span className="muted">
          <span className="num">{others.length + guests}</span> kişi
        </span>
      </header>
      {online && others.length === 0 && (
        <p className="empty">
          {guests > 1
            ? 'Misafirler ortalıkta dolanıyor, henüz takma ad seçen yok.'
            : 'Şimdilik sessiz. Linki gönder, masa şenlensin.'}
        </p>
      )}
      <ul className="online-list">
        {others.slice(0, 30).map((user) => (
          <OnlineRow key={user.id} user={user} />
        ))}
      </ul>
      {guests > 0 && others.length > 0 && <p className="muted small">ve {guests} misafir</p>}
    </section>
  );
}

function OnlineRow({ user }: { user: OnlineUser }) {
  const me = useApp((s) => s.me?.id);
  const go = useGoToTable();
  const [busy, setBusy] = useState(false);
  const call = async () => {
    setBusy(true);
    await go(() => challenge(user.id));
    setBusy(false);
  };
  return (
    <li>
      <Link href={`/oyuncu/${user.id}`}>
        <Person
          user={user}
          size={32}
          detail={
            user.id === me ? (
              'Sen'
            ) : user.presence === 'lobby' ? (
              <Rank user={user} />
            ) : (
              PRESENCE[user.presence]
            )
          }
        />
      </Link>
      {user.id !== me && user.presence === 'lobby' && (
        <Button size="sm" onClick={call} busy={busy} title={`${user.name} adlı oyuncuyu masana çağır`}>
          <Swords size={16} aria-hidden="true" /> Çağır
        </Button>
      )}
      {user.id !== me && user.room && user.presence !== 'lobby' && (
        <Link href={`/oda/${user.room}`} className="btn" data-size="sm">
          {user.presence === 'waiting' ? 'Git' : 'İzle'}
        </Link>
      )}
      {user.id !== me && !user.room && user.presence !== 'lobby' && (
        <Lock size={16} className="muted" aria-label="Özel masada" />
      )}
    </li>
  );
}

function LobbyChat() {
  const chat = useApp((s) => s.lobby?.chat ?? null);
  const me = useApp((s) => s.me?.id);
  const send = async (text: string) => {
    if (await ensureMe()) sayInLobby(text);
  };
  return (
    <section className="card lobby-chat" aria-labelledby="chat-title">
      <header>
        <h2 id="chat-title">Lobi sohbeti</h2>
      </header>
      <ChatList messages={chat ?? []} me={me} empty="Selam veren ilk kişi ol." />
      <ChatInput onSend={send} placeholder="Lobiye yaz…" />
    </section>
  );
}
