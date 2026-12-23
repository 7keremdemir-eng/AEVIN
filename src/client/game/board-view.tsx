import { type RefObject, useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import type { Side } from '../../shared/engine';
import type { Spot } from '../board/layout';
import type { Anchors, BoardConfig, BoardEvents, BoardRenderer } from '../board/renderer';
import { sound } from '../sound/sound';
import { effectiveQuality, type Settings, useSettings } from '../state/settings';

/** Tahtaya ne çizileceğine ve dokunuşların anlamına karar veren taraf (canlı masa ya da tekrar). */
export interface BoardController {
  attach(board: BoardRenderer): () => void;
  canDrag(spot: Spot): boolean;
  tap(spot: Spot): void;
  dragStart(spot: Spot): void;
  drop(from: Spot, to: Spot): boolean;
}

/** Tahta üstüne binen düğme ve yazıların ekrandaki yerleri. */
export const useAnchors = create<{ anchors: Anchors | null }>(() => ({ anchors: null }));

async function buildBoard(
  view: Settings['view'],
  host: HTMLElement,
  config: BoardConfig,
  events: BoardEvents,
  wanted: () => boolean,
): Promise<BoardRenderer | null> {
  if (view === '3d') {
    try {
      const { BoardScene } = await import('../board/scene');
      return wanted() ? new BoardScene(host, config, events) : null;
    } catch (error) {
      // Ekran kartı desteği yoksa oyun sade görünümle sürer.
      console.warn('3B görünüm açılamadı', error);
      host.replaceChildren();
    }
  }
  const { FlatBoard } = await import('../board/flat');
  return wanted() ? new FlatBoard(host, config, events) : null;
}

/** `stage` ekranda tahtaya ayrılan boş alandır; tahta tam oraya sığdırılır. */
export function BoardView({
  stage,
  bottom,
  controller,
}: {
  stage: RefObject<HTMLElement | null>;
  bottom: Side;
  controller: BoardController;
}) {
  const host = useRef<HTMLDivElement>(null);
  const board = useRef<BoardRenderer | null>(null);
  const { theme, view, quality, flipped } = useSettings();
  const [losses, setLosses] = useState(0);
  const [ready, setReady] = useState(false);
  // Ekran kartı ikinci kez de bırakırsa ısrar etme.
  const mode = losses > 1 ? '2d' : view;

  // biome-ignore lint/correctness/useExhaustiveDependencies: görünüm yalnızca bunlar değişince baştan kurulur; diğer ayarlar aşağıda işlenir
  useEffect(() => {
    let wanted = true;
    let detach = () => {};
    const measure = (): Pick<BoardConfig, 'insets' | 'compact'> => {
      const outer = host.current!.getBoundingClientRect();
      const inner = stage.current!.getBoundingClientRect();
      return {
        insets: {
          top: inner.top - outer.top,
          right: outer.right - inner.right,
          bottom: outer.bottom - inner.bottom,
          left: inner.left - outer.left,
        },
        compact: inner.width < 640 || inner.height < 460,
      };
    };
    const observer = new ResizeObserver(() => {
      // Sayfadan çıkılırken öğeler, bu gözlemci kapanmadan bir an önce kaybolur.
      if (!host.current || !stage.current) return;
      board.current?.resize();
      board.current?.configure(measure());
    });
    const events: BoardEvents = {
      canDrag: (spot) => controller.canDrag(spot),
      onTap: (spot) => controller.tap(spot),
      onDragStart: (spot) => controller.dragStart(spot),
      onDrop: (from, to) => controller.drop(from, to),
      onLayout: (anchors) => useAnchors.setState({ anchors }),
      onSound: (kind, strength) => sound.play(kind, strength),
      onLost: () => setLosses((n) => n + 1),
    };
    const config = { theme, bottom, flipped, quality: effectiveQuality(quality), ...measure() };
    void buildBoard(mode, host.current!, config, events, () => wanted).then((built) => {
      if (!built) return;
      if (!wanted) {
        built.dispose();
        return;
      }
      board.current = built;
      detach = controller.attach(built);
      observer.observe(host.current!);
      observer.observe(stage.current!);
      setReady(true);
    });
    return () => {
      wanted = false;
      observer.disconnect();
      detach();
      board.current?.dispose();
      board.current = null;
      useAnchors.setState({ anchors: null });
      setReady(false);
    };
  }, [mode, losses, controller]);

  useEffect(() => {
    board.current?.configure({ theme, bottom, flipped, quality: effectiveQuality(quality) });
  }, [theme, bottom, flipped, quality]);

  return (
    <>
      <div ref={host} className="board-host" data-ready={ready} />
      {!ready && (
        <div className="board-loading">
          <span className="spinner" aria-hidden="true" /> Masa hazırlanıyor
        </div>
      )}
    </>
  );
}
