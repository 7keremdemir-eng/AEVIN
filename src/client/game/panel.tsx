import { ArrowRightLeft, SmilePlus } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import { Link } from 'wouter';
import { formatMoves, type Move, other, type Side } from '../../shared/engine';
import type { TurnLog } from '../../shared/game';
import { PHRASES, PRANKS, type PrankId, REACTIONS } from '../../shared/social';
import { asset } from '../base';
import { pipLayout } from '../board/pips';
import { useApp } from '../state/app';
import { ChatInput, ChatList } from '../ui/chat';
import { ensureMe } from '../ui/identity';
import { Button, IconButton, Person, Tabs } from '../ui/kit';
import { table, useBottom, useSeat, useTable } from './table';

type Tab = 'chat' | 'moves' | 'people';

export function RoomPanel({ open }: { open: boolean }) {
  const [tab, setTab] = useState<Tab>('chat');
  const [tray, setTray] = useState(false);
  const room = useTable((s) => s.room);
  const chat = useTable((s) => s.chat);
  const unread = useTable((s) => s.unread);
  const me = useApp((s) => s.me?.id);
  const seat = useSeat();
  const reading = open && tab === 'chat' && !tray;

  useEffect(() => {
    if (reading && unread > 0) table.markRead();
  }, [reading, unread]);

  if (!room) return null;
  const muted = seat === null && !room.options.spectatorChat;
  const people = room.watchers.length + room.guests;

  return (
    <section className="panel" aria-label="Sohbet ve maç bilgisi">
      {tray ? (
        <SocialTray onPhrase={() => setTray(false)} />
      ) : (
        <>
          <Tabs<Tab>
            label="Panel"
            value={tab}
            options={[
              { value: 'chat', label: 'Sohbet' },
              { value: 'moves', label: 'Hamleler' },
              {
                value: 'people',
                label: (
                  <>
                    İzleyiciler <span className="num">{people}</span>
                  </>
                ),
              },
            ]}
            onChange={setTab}
          />
          <div className="panel-body">
            {tab === 'chat' ? (
              <ChatList messages={chat} me={me} empty="Laf atmak serbest. İlk lafı sen at." />
            ) : tab === 'moves' ? (
              <MoveList />
            ) : (
              <People />
            )}
          </div>
        </>
      )}
      <div className="panel-input">
        <IconButton
          label={tray ? 'Tepsiyi kapat' : 'Emoji, laf ve şaka'}
          aria-expanded={tray}
          onClick={() => setTray(!tray)}
        >
          <SmilePlus size={22} />
        </IconButton>
        <ChatInput
          onSend={async (text) => {
            if (!(await ensureMe())) return;
            table.say(text);
            setTab('chat');
          }}
          placeholder={muted ? 'Bu odada yalnızca oyuncular yazıyor' : 'Mesaj yaz…'}
          disabled={muted}
        />
      </div>
    </section>
  );
}

// ------------------------------------------------------------- emoji, laf, şaka

type TrayTab = 'react' | 'phrase' | 'prank';

function SocialTray({ onPhrase }: { onPhrase(): void }) {
  const [tab, setTab] = useState<TrayTab>('react');
  const guarded = async (action: () => void) => {
    if (await ensureMe()) action();
  };
  return (
    <div className="tray">
      <Tabs<TrayTab>
        label="Gönderilecekler"
        value={tab}
        options={[
          { value: 'react', label: 'Emoji' },
          { value: 'phrase', label: 'Laf at' },
          { value: 'prank', label: 'Şaka yap' },
        ]}
        onChange={setTab}
      />
      <div className="tray-body">
        {tab === 'react' && (
          <div className="tray-grid" data-kind="react">
            {REACTIONS.map(({ id, label }) => (
              <button key={id} type="button" title={label} onClick={() => guarded(() => table.react(id))}>
                <img src={asset(`emoji/${id}.webp`)} alt={label} width={36} height={36} loading="lazy" />
              </button>
            ))}
          </div>
        )}
        {tab === 'phrase' && (
          <div className="phrases">
            {PHRASES.map(({ group, items }) => (
              <section key={group}>
                <h3>{group}</h3>
                <div>
                  {items.map((text) => (
                    <button
                      key={text}
                      type="button"
                      onClick={() =>
                        guarded(() => {
                          table.say(text);
                          onPhrase();
                        })
                      }
                    >
                      {text}
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
        {tab === 'prank' && <PrankPicker onSend={(id, target) => guarded(() => table.prank(id, target))} />}
      </div>
    </div>
  );
}

function PrankPicker({ onSend }: { onSend(id: PrankId, target: Side): void }) {
  const room = useTable((s) => s.room);
  const seat = useSeat();
  const bottom = useBottom();
  const [aim, setAim] = useState<Side>(other(seat ?? bottom));
  if (!room) return null;
  const target = seat === null ? aim : other(seat);
  const victim = room.seats[target];
  if (!victim) return <p className="empty">Şaka yapacak kimse yok; önce masaya biri otursun.</p>;
  return (
    <>
      <p className="tray-target">
        <span>
          Hedef: <strong>{victim.name}</strong>
        </span>
        {seat === null && room.seats[other(target)] && (
          <Button size="sm" variant="ghost" onClick={() => setAim(other(target))}>
            <ArrowRightLeft size={16} aria-hidden="true" /> Diğerine
          </Button>
        )}
      </p>
      <div className="tray-grid" data-kind="prank">
        {PRANKS.map(({ id, label }) => (
          <button key={id} type="button" onClick={() => onSend(id, target)}>
            <img src={asset(`emoji/${id}.webp`)} alt="" width={36} height={36} loading="lazy" />
            <span>{label}</span>
          </button>
        ))}
      </div>
    </>
  );
}

// ------------------------------------------------------------- hamle listesi

export function DieFace({ value, size = 18 }: { value: number; size?: number }) {
  return (
    <svg viewBox="-10 -10 20 20" width={size} height={size} role="img" aria-label={String(value)}>
      <rect x={-9.4} y={-9.4} width={18.8} height={18.8} rx={4} fill="#f4ecdb" />
      {pipLayout(value).map(([x, y]) => (
        <circle key={`${x},${y}`} cx={x * 5} cy={y * 5} r={2} fill="#1c1715" />
      ))}
    </svg>
  );
}

const CUBE_TEXT = { double: 'katladı', take: 'kabul etti', drop: 'bıraktı' } as const;

/** Geçmişteki el, hamle nesnesi yerine [nereden, nereye] çiftleri taşır. */
const asMoves = (pairs: [number, number][]): Move[] =>
  pairs.map(([from, to]) => ({ from, to, die: 0, hit: false }));

export const LogLine = memo(function LogLine({ entry, no }: { entry: TurnLog; no: number }) {
  return (
    <>
      <span className="num log-no">{no}</span>
      <span className="disc" data-side={entry.s} />
      {entry.d ? (
        <>
          <span className="log-dice">
            <DieFace value={entry.d[0]} />
            <DieFace value={entry.d[1]} />
          </span>
          <span className="num log-moves">
            {entry.m && entry.m.length > 0 ? formatMoves(asMoves(entry.m)) : 'gele'}
          </span>
        </>
      ) : (
        <span className="log-moves">{entry.c ? CUBE_TEXT[entry.c] : 'kapılar kapalı'}</span>
      )}
    </>
  );
});

function MoveList() {
  const log = useTable((s) => s.log);
  const list = useRef<HTMLOListElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: yeni el eklenince sona kay
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [log.length]);
  if (log.length === 0) return <p className="empty">Bu oyunda henüz el oynanmadı.</p>;
  return (
    <ol ref={list} className="log">
      {log.map((entry, i) => (
        <li key={i}>
          <LogLine entry={entry} no={i + 1} />
        </li>
      ))}
    </ol>
  );
}

// ------------------------------------------------------------- izleyiciler

function People() {
  const room = useTable((s) => s.room);
  const me = useApp((s) => s.me?.id);
  if (!room) return null;
  const { watchers, guests } = room;
  if (watchers.length + guests === 0)
    return <p className="empty">Şu an izleyen yok. Linki paylaşırsan herkes maçı canlı izleyebilir.</p>;
  return (
    <ul className="people">
      {watchers.map((user) => (
        <li key={user.id}>
          <Link href={`/oyuncu/${user.id}`}>
            <Person user={user} size={32} detail={user.id === me ? 'Sen' : undefined} />
          </Link>
        </li>
      ))}
      {guests > 0 && (
        <li className="muted">
          {watchers.length > 0 ? 've ' : ''}
          <span className="num">{guests}</span> misafir
        </li>
      )}
    </ul>
  );
}
