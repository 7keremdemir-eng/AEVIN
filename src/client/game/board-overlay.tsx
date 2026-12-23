import { Undo2 } from 'lucide-react';
import { type CSSProperties, useMemo } from 'react';
import { at, decodeBoard, isShutOut, legalMoves, OFF, other, type Side } from '../../shared/engine';
import { canDouble, isBearingOff, kindValue } from '../../shared/game';
import type { MatchView, RoomView } from '../../shared/protocol';
import { serverNow } from '../client';
import { Button } from '../ui/kit';
import { useAnchors } from './board-view';
import { table, useSeat, useTable } from './table';

const place = ({ x, y }: { x: number; y: number }): CSSProperties => ({ left: x, top: y });

/** Kendiliğinden basılacak düğme, kalan süre boyunca içten dolar. */
const countdown = (at: number | null) => ({
  'data-auto': at !== null,
  style: { '--wait': `${at === null ? 0 : Math.max(0, at - serverNow())}ms` } as CSSProperties,
});

/** Tahtanın üstünde, oyuncunun zar bölgesinde duran düğmeler. */
export function BoardActions() {
  const seat = useSeat();
  const room = useTable((s) => s.room);
  const shown = useTable((s) => s.shown);
  const rolling = useTable((s) => s.rolling);
  if (!room || !shown || seat === null || rolling || shown.paused || shown.winner !== null) return null;
  if (shown.game.turn !== seat) return null;
  if (shown.game.phase === 'roll') return <RollActions seat={seat} room={room} shown={shown} />;
  if (shown.game.phase === 'move') return <MoveActions seat={seat} room={room} shown={shown} />;
  return null;
}

interface ActionProps {
  seat: Side;
  room: RoomView;
  shown: MatchView;
}

/** Zar ve katlama düğmelerinin birbirine değmeden yan yana durduğu en kısa aralık (px). */
const ROOMY = 130;

function RollActions({ seat, room, shown }: ActionProps) {
  const anchors = useAnchors((s) => s.anchors);
  const sent = useTable((s) => s.sent);
  const autoAt = useTable((s) => s.match?.autoAt ?? null);
  const { game, score, target } = shown;
  const mayDouble = canDouble(game, seat, room.options.rules, score, target);
  const { auto } = room.seats[seat]!;
  const board = decodeBoard(game.board);
  const shutOut = isShutOut(board, seat);
  // Sunucu kendisi hemen ilerletecekse düğme bir an görünüp kaybolmasın.
  const automatic = shutOut || auto.roll || (auto.bearOff && isBearingOff(board, seat));
  if (!anchors || (automatic && autoAt === null)) return null;
  // Tahta küçükse iki yarısına sığmazlar; o zaman yana doğru açılırlar.
  const mine = anchors.dice[seat];
  const across = anchors.dice[other(seat)];
  const gap = mine.x - across.x;
  const push = mayDouble ? (Math.sign(gap) * Math.max(0, ROOMY - Math.abs(gap))) / 2 : 0;
  return (
    <>
      <div className="board-actions" style={place({ x: mine.x + push, y: mine.y })}>
        <button
          key={autoAt}
          type="button"
          className="roll-button"
          disabled={sent !== null}
          onClick={() => table.roll()}
          {...countdown(autoAt)}
        >
          {shutOut ? 'Pas geç' : 'Zar at'}
        </button>
      </div>
      {/* Yanlışlıkla basılmasın diye zar düğmesinin yanında değil, tahtanın öbür yarısında durur. */}
      {mayDouble && (
        <div className="board-actions" style={place({ x: across.x - push, y: across.y })}>
          <button
            type="button"
            className="double-button"
            title="Katla (K)"
            disabled={sent !== null}
            onClick={() => table.double()}
          >
            Katla <small>oyun {game.cube * 2} puan olur</small>
          </button>
        </div>
      )}
    </>
  );
}

function MoveActions({ seat, room, shown }: ActionProps) {
  const anchors = useAnchors((s) => s.anchors);
  const sent = useTable((s) => s.sent);
  const autoAt = useTable((s) => s.match?.autoAt ?? null);
  const endsAt = useTable((s) => s.match?.turnEndsAt ?? null);
  const { game } = shown;
  const { rules, turnSeconds } = room.options;
  const { done, won } = useMemo(() => {
    const board = decodeBoard(game.board);
    return {
      done: legalMoves(board, game.turn, game.left, game.frozen, rules).length === 0,
      won: at(board, game.turn, OFF) === 15,
    };
  }, [game, rules]);
  // Süre dolduysa eli sistem tamamlıyor.
  const takenOver = turnSeconds > 0 && endsAt === null;
  if (!anchors || game.moves.length === 0 || won || takenOver) return null;
  return (
    <div className="board-actions" data-row="true" style={place(anchors.dice[other(seat)])}>
      <Button size="sm" onClick={() => table.undo()} title="Geri al (Z)">
        <Undo2 size={17} aria-hidden="true" /> Geri al
      </Button>
      {done && (
        <button
          key={autoAt}
          type="button"
          className="done-button"
          disabled={sent !== null}
          onClick={() => table.commit()}
          {...countdown(autoAt)}
        >
          Bitir
        </button>
      )}
    </div>
  );
}

/** Zar adı, "Gele!", "N. oyun" gibi kısa duyurular. */
export function BoardBanner() {
  const banner = useTable((s) => s.banner);
  const anchors = useAnchors((s) => s.anchors);
  if (!banner || !anchors) return null;
  const { board, dice, unit } = anchors;
  // Oyuncunun duyurusu, aynı yerde duran düğmenin üstünü örtmeyecek kadar yukarıda çıkar.
  const spot =
    banner.side === null
      ? { x: (board.left + board.right) / 2, y: (board.top + board.bottom) / 2 }
      : { x: dice[banner.side].x, y: dice[banner.side].y - Math.max(48, unit * 1.75) };
  return (
    <output key={banner.id} className="banner" data-tone={banner.tone} style={place(spot)}>
      {banner.text}
    </output>
  );
}

/** Rakibin katlama ya da pes teklifine cevap. */
export function Offers() {
  const seat = useSeat();
  const room = useTable((s) => s.room);
  const shown = useTable((s) => s.shown);
  const offer = useTable((s) => s.match?.resignOffer ?? null);
  if (!room || !shown || shown.winner !== null) return null;
  const { game } = shown;
  const name = (side: Side) => room.seats[side]?.name ?? 'Rakip';

  if (game.phase === 'double') {
    if (other(game.turn) !== seat)
      return <p className="stage-note">{name(other(game.turn))} katlamaya cevap verecek…</p>;
    return (
      <section
        className="offer"
        data-cube="true"
        role="alertdialog"
        aria-labelledby="offer-title"
        aria-describedby="offer-text"
      >
        <h2 id="offer-title">{name(game.turn)} katladı</h2>
        <p id="offer-text">
          Kabul edersen bu oyun <strong className="num">{game.cube * 2}</strong> puan olur ve küp sana geçer.
          Bırakırsan oyunu <strong className="num">{game.cube}</strong> puanla kaybedersin.
        </p>
        <div>
          <Button variant="primary" onClick={() => table.answer(true)}>
            Kabul et
          </Button>
          <Button variant="danger" onClick={() => table.answer(false)}>
            Bırak
          </Button>
        </div>
      </section>
    );
  }

  if (offer && seat !== null && game.phase !== 'over') {
    if (offer.by === seat) return <p className="stage-note">Pes teklifin gitti, cevap bekleniyor…</p>;
    const points = kindValue(offer.kind) * game.cube;
    return (
      <section
        className="offer"
        role="alertdialog"
        aria-labelledby="offer-title"
        aria-describedby="offer-text"
      >
        <h2 id="offer-title">{name(offer.by)} pes ediyor</h2>
        <p id="offer-text">
          Kabul edersen oyunu <strong className="num">{points}</strong> puanla alırsın.{' '}
          {offer.kind === 'single' ? 'Mars' : 'Katmerli mars'} yapabileceğini düşünüyorsan oynamaya devam et.
        </p>
        <div>
          <Button variant="primary" onClick={() => table.answerResign(true)}>
            Kabul et
          </Button>
          <Button onClick={() => table.answerResign(false)}>Oynamaya devam</Button>
        </div>
      </section>
    );
  }
  return null;
}
