import { memo } from 'react';
import { at, type Dice, decodeBoard, INITIAL_BOARD, type Side } from '../../shared/engine';
import { CHECKER, checkerSlot, makeLayout, pointX } from '../board/layout';
import { pipLayout } from '../board/pips';
import { THEMES } from '../board/themes';

const LAYOUT = makeLayout(true, false);
const VIEW = { bottom: 0 as Side };
const { flat, checkers } = THEMES[0]!;

const triangles = (even: boolean): string =>
  Array.from({ length: 24 }, (_, i) => i + 1)
    .filter((q) => (q % 2 === 0) === even)
    .map((q) => {
      const x = pointX(LAYOUT, q);
      const s = q <= 12 ? 1 : -1;
      const base = s * (LAYOUT.half - 0.05);
      return `M${x - 0.46} ${base}H${x + 0.46}L${x} ${s * (LAYOUT.half - 5)}Z`;
    })
    .join('');
const LIGHT = triangles(true);
const DARK = triangles(false);

/** Lobideki canlı oyun kartları için hafif, düz tahta çizimi. */
export const MiniBoard = memo(function MiniBoard({
  board,
  dice = null,
  turn = null,
}: {
  board: string | null;
  dice?: Dice | null;
  turn?: Side | null;
}) {
  const position = decodeBoard(board ?? INITIAL_BOARD);
  const { width, height, half } = LAYOUT;
  const discs = ([0, 1] as const).flatMap((side) =>
    Array.from({ length: 26 }, (_, point) => point).flatMap((point) =>
      Array.from({ length: at(position, side, point) }, (_, index) => {
        const slot = checkerSlot(LAYOUT, VIEW, side, point, index);
        const key = `${side}-${point}-${index}`;
        const { color } = checkers[side];
        return slot.standing ? (
          <rect key={key} x={slot.x - 0.45} y={slot.z - 0.13} width={0.9} height={0.22} fill={color} />
        ) : (
          <circle
            key={key}
            cx={slot.x}
            cy={slot.z}
            r={CHECKER.radius - 0.02}
            fill={color}
            stroke={side === 0 ? '#a08c66' : '#0c0807'}
            strokeWidth={0.07}
          />
        );
      }),
    ),
  );
  return (
    <svg
      className="mini-board"
      viewBox={`${-width / 2} ${-height / 2} ${width} ${height}`}
      role="img"
      aria-label="Oyunun şu anki hâli"
    >
      <rect x={-width / 2} y={-height / 2} width={width} height={height} rx={0.3} fill={flat.frame} />
      {LAYOUT.fieldX.map((x) => (
        <rect
          key={x}
          x={x - LAYOUT.fieldWidth / 2}
          y={-half}
          width={LAYOUT.fieldWidth}
          height={half * 2}
          fill={flat.field}
        />
      ))}
      <rect
        x={LAYOUT.trayX - LAYOUT.tray / 2}
        y={-half}
        width={LAYOUT.tray}
        height={half * 2}
        fill="#2a150b"
      />
      <path d={LIGHT} fill={flat.b} />
      <path d={DARK} fill={flat.a} />
      {discs}
      {dice && turn !== null && (
        <g transform={`translate(${LAYOUT.fieldX[turn === VIEW.bottom ? 1 : 0]} 0)`}>
          {dice.map((value, i) => (
            <g key={i} transform={`translate(${i === 0 ? -0.8 : 0.8} 0)`}>
              <rect x={-0.62} y={-0.62} width={1.24} height={1.24} rx={0.24} fill="#f5eddb" />
              {pipLayout(value).map(([x, y]) => (
                <circle key={`${x}${y}`} cx={x * 0.33} cy={y * 0.33} r={0.14} fill="#1b1614" />
              ))}
            </g>
          ))}
        </g>
      )}
    </svg>
  );
});
