import { ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { useLocation } from 'wouter';
import { commitment, diceAt, other, type Side } from '../../shared/engine';
import { kindValue, WIN_LABELS, type WinKind } from '../../shared/game';
import type { MatchView } from '../../shared/protocol';
import { Button, Dialog, Segmented } from '../ui/kit';
import { DieFace } from './panel';
import { StatsTable } from './result';
import { table, useSeat, useTable } from './table';

export type RoomDialog = 'leave' | 'resign' | 'fair' | null;

export function RoomDialogs({ open, onClose }: { open: RoomDialog; onClose(): void }) {
  if (open === 'leave') return <LeaveDialog onClose={onClose} />;
  if (open === 'resign') return <ResignDialog onClose={onClose} />;
  if (open === 'fair') return <FairDialog onClose={onClose} />;
  return null;
}

/** Maçı şimdi bitirirsem ne olur? */
function IfLeft({ match: { score, ifLeft }, seat }: { match: MatchView; seat: Side }) {
  const { winner, score: end } = ifLeft[seat];
  if (winner === null) return <p>Maçı şimdi bitirirsen sayılmaz, çünkü henüz hiç oynamadın.</p>;
  const rival = other(seat);
  const points = <strong className="num">{`${end[winner]}-${end[other(winner)]}`}</strong>;
  let outcome = <>maçı {points} rakibin kazanır.</>;
  if (winner === seat) outcome = <>maç {points} senin olur.</>;
  else if (end[seat] === end[rival]) outcome = <>skor {points} eşit kalır ve maçı rakibin kazanır.</>;
  return (
    <p>
      Maçı şimdi bitirirsen {end[rival] > score[rival] && 'bu oyun rakibine yazılır, '}
      {outcome}
    </p>
  );
}

/** Maç sürerken masadan ayrılmak isteyene ne olacağını söyler. */
function LeaveDialog({ onClose }: { onClose(): void }) {
  const [, navigate] = useLocation();
  const match = useTable((s) => s.match);
  const seat = useSeat();
  return (
    <Dialog
      title="Maç sürüyor"
      onClose={onClose}
      footer={
        <>
          <Button
            variant="danger"
            onClick={() => {
              table.forfeit();
              onClose();
            }}
          >
            Maçı bitir
          </Button>
          <Button onClick={() => navigate('/')}>Lobiye çık</Button>
          <Button variant="primary" onClick={onClose}>
            Masada kal
          </Button>
        </>
      }
    >
      {match && seat !== null && <IfLeft match={match} seat={seat} />}
      <p>
        Lobiye çıkarsan yerin durur, istediğinde dönebilirsin. Ama bir dakikadan uzun yok olursan rakibin maçı
        bitirebilir.
      </p>
    </Dialog>
  );
}

function ResignDialog({ onClose }: { onClose(): void }) {
  const [kind, setKind] = useState<WinKind>('single');
  const room = useTable((s) => s.room);
  const cube = useTable((s) => s.shown?.game.cube ?? 1);
  if (!room) return null;
  const kinds: WinKind[] = [
    'single',
    'gammon',
    ...(room.options.rules.tripleGame ? (['backgammon'] as const) : []),
  ];
  return (
    <Dialog
      title="Pes et"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button
            variant="primary"
            onClick={() => {
              table.resign(kind);
              onClose();
            }}
          >
            Teklif et
          </Button>
        </>
      }
    >
      <Segmented
        label="Neyi veriyorsun?"
        value={kind}
        options={kinds.map((value) => ({
          value,
          label: (
            <>
              {WIN_LABELS[value]} <span className="num muted">{kindValue(value) * cube} puan</span>
            </>
          ),
        }))}
        onChange={setKind}
        hint="Bu oyunu bitirir, maç sürer. Daha çok puan alabileceği bir oyunda rakibin teklifi reddedip oynamaya devam edebilir."
      />
    </Dialog>
  );
}

/** Zar tutulmadığını gösteren rapor: taahhüt, tohumlar ve tarayıcıda doğrulama. */
function FairDialog({ onClose }: { onClose(): void }) {
  const match = useTable((s) => s.match);
  const room = useTable((s) => s.room);
  const seat = useSeat();
  const [check, setCheck] = useState<null | { ok: boolean; dice: [number, number][] }>(null);
  const names: [string, string] = [room?.seats[0]?.name ?? '1. oyuncu', room?.seats[1]?.name ?? '2. oyuncu'];
  const verify = () => {
    const { server, client, commit } = match!.fair;
    if (!server) return;
    setCheck({
      ok: commitment(server) === commit,
      dice: Array.from({ length: 24 }, (_, i) => diceAt(server, client, i)),
    });
  };
  return (
    <Dialog title="Zar raporu" onClose={onClose}>
      {match?.rigged ? (
        <p>Bu maçta robota karşı torpil açıldı. Zarlar rastgele gelmedi, torpilli oyuncudan yana seçildi.</p>
      ) : (
        <p>
          Maçın bütün zarları, maç başlamadan önce kilitlenen gizli bir sayıyla iki oyuncunun tarayıcısından
          gelen rastgele sayılardan hesaplanır. Sunucu dahil kimse zarı sonradan değiştiremez.
        </p>
      )}
      {match ? (
        <>
          {seat !== null || match.stats.some((s) => s.rolls > 0) ? (
            <StatsTable stats={match.stats} names={names} />
          ) : null}
          {!match.rigged && (
            <dl className="seeds">
              <dt>Kilit (maçtan önce yayınlandı)</dt>
              <dd>{match.fair.commit}</dd>
              <dt>Oyuncuların katkısı</dt>
              <dd>{match.fair.client}</dd>
              <dt>Gizli sayı</dt>
              <dd>{match.fair.server ?? 'Maç bitince burada açıklanır.'}</dd>
            </dl>
          )}
          {match.fair.server && !match.rigged && !check && (
            <Button onClick={verify}>
              <ShieldCheck size={18} aria-hidden="true" /> Zarları kendi tarayıcında doğrula
            </Button>
          )}
          {check && (
            <div className="verified" data-ok={check.ok}>
              <p>
                {check.ok
                  ? 'Kilit tutuyor. Maçın ilk zarları bu sayılardan aynen şöyle çıkıyor:'
                  : 'Kilit gizli sayıyla uyuşmuyor!'}
              </p>
              <div>
                {check.dice.map(([a, b], i) => (
                  <span key={i}>
                    <DieFace value={a} size={20} />
                    <DieFace value={b} size={20} />
                  </span>
                ))}
              </div>
            </div>
          )}
        </>
      ) : (
        <dl className="seeds">
          <dt>Sıradaki maçın kilidi</dt>
          <dd>{room?.commit}</dd>
        </dl>
      )}
    </Dialog>
  );
}
