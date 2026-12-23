import { Bot, Swords } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLocation } from 'wouter';
import type { BotLevel } from '../../bot';
import { other } from '../../shared/engine';
import { describeOptions } from '../../shared/options';
import type { RoomView } from '../../shared/protocol';
import { callBot, invite, sit, stand, watchLobby } from '../client';
import { sound } from '../sound/sound';
import { messageOf, toast, useApp } from '../state/app';
import { useServerClock } from '../ui/hooks';
import { ensureMe, IdentityForm } from '../ui/identity';
import { Avatar, Button, Person } from '../ui/kit';
import { QrCode, roomLink, ShareButtons } from '../ui/share';
import { useSeat, useTable } from './table';

/** Maç başlamadan önce tahtanın üstünde duran kart: davet, katılma ya da geri sayım. */
export function Lounge() {
  const room = useTable((s) => s.room);
  const seat = useSeat();
  const final = useTable((s) => s.final);
  const [watching, setWatching] = useState(false);
  if (!room) return null;
  if (room.status === 'starting') return <Versus room={room} />;
  // Biten maçın sonucuna bakılırken araya girme.
  if (room.status !== 'waiting' || final) return null;
  if (seat !== null) return <InviteCard room={room} />;
  if (watching || !room.seats.includes(null))
    return <WaitingNote room={room} onJoin={() => setWatching(false)} />;
  return <JoinCard room={room} onWatch={() => setWatching(true)} />;
}

const LEVELS: { level: BotLevel; label: string }[] = [
  { level: 'easy', label: 'Çırak' },
  { level: 'medium', label: 'Kalfa' },
  { level: 'hard', label: 'Usta' },
];

function InviteCard({ room }: { room: RoomView }) {
  const me = useApp((s) => s.me);
  const seat = useSeat();
  const [, navigate] = useLocation();
  const url = roomLink(room.code);
  const rival = seat === null ? null : room.seats[other(seat)];

  // Rakip koltukta ama bağlantısı yok: linki yeniden göstermeye gerek yok.
  if (rival)
    return (
      <section className="lounge">
        <h2>{rival.name} masada, bağlantısı bekleniyor</h2>
        <p className="muted">Sayfayı açtığı anda maç başlar.</p>
        <Button onClick={() => navigate('/')}>Lobiye dön</Button>
      </section>
    );

  return (
    <section className="lounge" aria-labelledby="lounge-title">
      <header>
        <div>
          <h2 id="lounge-title">Arkadaşını masaya çağır</h2>
          <p className="muted">{describeOptions(room.options)}</p>
        </div>
        <QrCode text={url} label="Odanın karekodu" />
      </header>
      <ShareButtons url={url} text={`${me?.name ?? 'Arkadaşın'} seni tavlaya çağırıyor!`} />
      <p className="lounge-code">
        Oda kodu <strong className="num">{room.code}</strong>
      </p>
      <OnlineInvites />
      {room.hostId === me?.id && (
        <div className="lounge-bots">
          <span>
            <Bot size={18} aria-hidden="true" /> Beklerken bota karşı:
          </span>
          {LEVELS.map(({ level, label }) => (
            <Button key={level} size="sm" onClick={() => callBot(level)}>
              {label}
            </Button>
          ))}
        </div>
      )}
      <Button variant="ghost" size="sm" onClick={stand}>
        Masadan kalk
      </Button>
    </section>
  );
}

function OnlineInvites() {
  useEffect(watchLobby, []);
  const me = useApp((s) => s.me?.id);
  const online = useApp((s) => s.lobby?.online);
  const [asked, setAsked] = useState<string[]>([]);
  const free = (online ?? []).filter((user) => user.presence === 'lobby' && user.id !== me).slice(0, 6);
  if (free.length === 0) return null;
  const call = async (id: string, name: string) => {
    setAsked((now) => [...now, id]);
    try {
      await invite(id);
      toast(`${name} çağrıldı`);
    } catch (error) {
      toast(messageOf(error), 'error');
      setAsked((now) => now.filter((x) => x !== id));
    }
  };
  return (
    <ul className="lounge-online" aria-label="Lobidekiler">
      {free.map((user) => (
        <li key={user.id}>
          <Person user={user} size={30} />
          <Button size="sm" disabled={asked.includes(user.id)} onClick={() => call(user.id, user.name)}>
            <Swords size={15} aria-hidden="true" /> {asked.includes(user.id) ? 'Çağrıldı' : 'Çağır'}
          </Button>
        </li>
      ))}
    </ul>
  );
}

function JoinCard({ room, onWatch }: { room: RoomView; onWatch(): void }) {
  const me = useApp((s) => s.me);
  const [busy, setBusy] = useState(false);
  const host = room.seats.find((s) => s !== null);
  const join = async () => {
    setBusy(true);
    try {
      await sit();
    } catch (error) {
      toast(messageOf(error), 'error');
    }
    setBusy(false);
  };
  return (
    <section className="lounge" aria-labelledby="join-title">
      {host && <Avatar id={host.avatar} size={64} />}
      <div>
        <h2 id="join-title">{host ? `${host.name} seni tavlaya çağırıyor` : 'Masa boş, ilk sen otur'}</h2>
        <p className="muted">{describeOptions(room.options)}</p>
      </div>
      {me ? (
        <Button variant="primary" size="lg" block busy={busy} onClick={join}>
          Masaya otur
        </Button>
      ) : (
        <IdentityForm action="Masaya otur" onDone={join} />
      )}
      <Button variant="ghost" onClick={onWatch}>
        Yalnızca izleyeceğim
      </Button>
    </section>
  );
}

function WaitingNote({ room, onJoin }: { room: RoomView; onJoin(): void }) {
  return (
    <p className="stage-note">
      Rakip bekleniyor; maç başlayınca buradan izlersin.
      {room.seats.includes(null) && (
        <Button
          size="sm"
          onClick={async () => {
            if (await ensureMe()) onJoin();
          }}
        >
          Ben oturayım
        </Button>
      )}
    </p>
  );
}

function Versus({ room }: { room: RoomView }) {
  const left = Math.max(0, (room.startsAt ?? 0) - useServerClock(true, 100));
  const seconds = Math.ceil(left / 1000);
  useEffect(() => {
    if (seconds > 0) sound.play('tick');
  }, [seconds]);
  const [a, b] = room.seats;
  const { headToHead } = room;
  const met = headToHead !== null && headToHead[0] + headToHead[1] > 0;
  if (!a || !b) return null;
  return (
    <section className="versus" aria-live="assertive">
      <div>
        <Avatar id={a.avatar} size={84} />
        <strong>{a.name}</strong>
      </div>
      <p className="num" key={seconds}>
        {seconds || 'Başla'}
      </p>
      <div>
        <Avatar id={b.avatar} size={84} />
        <strong>{b.name}</strong>
      </div>
      <small>
        {met ? (
          <>
            Aranızdaki maçlar: <span className="num">{`${headToHead[0]} – ${headToHead[1]}`}</span>
          </>
        ) : (
          describeOptions(room.options)
        )}
      </small>
    </section>
  );
}
