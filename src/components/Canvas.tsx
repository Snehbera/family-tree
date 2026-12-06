import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { TreeData, ViewSettings } from '../types';
import { roundedPath, type Layout } from '../lib/layout';
import { PersonCard } from './PersonCard';
import { Icon } from './Icons';

export interface ScreenRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface CanvasHandle {
  centerOn: (id?: string) => void;
  fit: () => void;
  exportPng: (filename: string) => Promise<void>;
}

interface Props {
  layout: Layout;
  data: TreeData;
  settings: ViewSettings;
  focusId: string;
  /** changes when a different tree is opened, forcing a re-centre */
  resetKey: string;
  menuOpen: boolean;
  editMode: boolean;
  onSelect: (id: string) => void;
  onBackgroundClick: () => void;
  onToggleUnion: (unionId: string) => void;
  onSwapUnions: (a: string, b: string) => void;
  overlay?: (info: { rect: ScreenRect | null; vw: number; vh: number }) => ReactNode;
}

const MIN_K = 0.15;
const MAX_K = 2.5;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/* ---------------- world (memoised: panning never re-renders the cards) ---------------- */

interface WorldProps {
  layout: Layout;
  data: TreeData;
  settings: ViewSettings;
  focusId: string;
  menuOpen: boolean;
  editMode: boolean;
  onSelect: (id: string) => void;
  onToggleUnion: (id: string) => void;
  onSwapUnions: (a: string, b: string) => void;
}

const World = memo(
  forwardRef<HTMLDivElement, WorldProps>(function World(
    { layout, data, settings, focusId, menuOpen, editMode, onSelect, onToggleUnion, onSwapUnions },
    ref,
  ) {
    const { dims } = layout;
    return (
      <div
        ref={ref}
        className="relative"
        style={{ width: layout.width, height: layout.height }}
      >
        <svg
          width={layout.width}
          height={layout.height}
          className="pointer-events-none absolute left-0 top-0"
          fill="none"
        >
          {layout.edges.map((e) => {
            const d = roundedPath(e.points, e.kind === 'marriage' ? 0 : 12);
            if (e.kind === 'marriage') {
              return (
                <path
                  key={e.key}
                  d={d}
                  stroke={e.status === 'divorced' ? '#a8a29e' : '#be5a6e'}
                  strokeWidth={e.status === 'divorced' ? 2 : 2.5}
                  strokeDasharray={e.status === 'divorced' ? '6 5' : undefined}
                  strokeLinecap="round"
                />
              );
            }
            return (
              <path
                key={e.key}
                d={d}
                stroke={e.kind === 'adoptive' ? '#c28a2c' : '#78716c'}
                strokeWidth={2}
                strokeDasharray={e.kind === 'adoptive' ? '2 6' : undefined}
                strokeLinecap="round"
              />
            );
          })}
        </svg>

        {layout.nodes.map((n) => {
          const person = data.persons[n.id];
          if (!person) return null;
          return (
            <PersonCard
              key={n.id}
              person={person}
              x={n.x}
              y={n.y}
              dims={dims}
              settings={settings}
              isFocus={n.id === focusId}
              active={menuOpen && n.id === focusId}
              onClick={onSelect}
            />
          );
        })}

        {layout.unions.map((u) => (
          <div key={u.id}>
            {u.hasIcon && (
              <button
                type="button"
                title={
                  editMode
                    ? u.status === 'married'
                      ? 'Married – click to mark as divorced'
                      : 'Divorced – click to mark as married'
                    : u.status === 'married'
                      ? 'Married'
                      : 'Divorced'
                }
                onClick={(e) => {
                  e.stopPropagation();
                  if (editMode) onToggleUnion(u.id);
                }}
                className={`absolute flex h-7 w-7 items-center justify-center rounded-full border-2 bg-white shadow-sm ${
                  u.status === 'married' ? 'border-rose-400 text-rose-600' : 'border-stone-400 text-stone-500'
                } ${editMode ? 'cursor-pointer hover:scale-110' : 'cursor-default'} transition-transform`}
                style={{ left: u.x - 14, top: u.y - 14 }}
              >
                {u.status === 'married' ? (
                  <Icon name="heart" size={15} />
                ) : (
                  <span className="relative flex">
                    <Icon name="heart" size={15} />
                    <svg width="15" height="15" viewBox="0 0 24 24" className="absolute inset-0" stroke="#78716c" strokeWidth={2.4} strokeLinecap="round">
                      <path d="M4 20L20 4" />
                    </svg>
                  </span>
                )}
              </button>
            )}
            {editMode && u.swapWithId && (
              <button
                type="button"
                data-no-export="1"
                title="Swap display order with the neighbouring set"
                onClick={(e) => {
                  e.stopPropagation();
                  onSwapUnions(u.id, u.swapWithId!);
                }}
                className="absolute flex h-5 w-5 items-center justify-center rounded-full border border-stone-300 bg-white text-stone-600 shadow-sm hover:bg-emerald-50 hover:text-emerald-700"
                style={{ left: u.x - 10, top: u.y + (u.hasIcon ? 18 : 6) }}
              >
                <Icon name="swap" size={11} />
              </button>
            )}
          </div>
        ))}
      </div>
    );
  }),
);

/* ---------------- canvas ---------------- */

export const Canvas = forwardRef<CanvasHandle, Props>(function Canvas(props, ref) {
  const { layout, data, settings, focusId, resetKey, menuOpen, editMode, onSelect, onBackgroundClick, onToggleUnion, onSwapUnions, overlay } = props;

  const vpRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const [smooth, setSmooth] = useState(false);
  const viewRef = useRef(view);
  viewRef.current = view;
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const sizeRef = useRef(size);
  sizeRef.current = size;
  const smoothTimer = useRef<number | undefined>(undefined);

  const animate = useCallback(() => {
    setSmooth(true);
    window.clearTimeout(smoothTimer.current);
    smoothTimer.current = window.setTimeout(() => setSmooth(false), 420);
  }, []);

  // viewport size
  useLayoutEffect(() => {
    const el = vpRef.current;
    if (!el) return;
    const update = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const zoomAt = useCallback((px: number, py: number, factor: number) => {
    setView((v) => {
      const k = clamp(v.k * factor, MIN_K, MAX_K);
      const r = k / v.k;
      return { k, x: px - (px - v.x) * r, y: py - (py - v.y) * r };
    });
  }, []);

  const centerNode = useCallback(
    (id: string | undefined, withAnimation: boolean, k?: number) => {
      const n = layoutRef.current.nodeMap.get(id ?? '');
      const s = sizeRef.current;
      if (!n || !s.w) return;
      if (withAnimation) animate();
      const dims = layoutRef.current.dims;
      setView((v) => {
        const kk = k ?? v.k;
        return {
          k: kk,
          x: s.w / 2 - (n.x + dims.w / 2) * kk,
          y: s.h / 2 - (n.y + dims.h / 2) * kk,
        };
      });
    },
    [animate],
  );

  const fit = useCallback(() => {
    const l = layoutRef.current;
    const s = sizeRef.current;
    if (!l.width || !s.w) return;
    animate();
    const k = clamp(Math.min(s.w / l.width, s.h / l.height) * 0.96, MIN_K, 1);
    setView({ k, x: (s.w - l.width * k) / 2, y: (s.h - l.height * k) / 2 });
  }, [animate]);

  const exportPng = useCallback(async (filename: string) => {
    const node = worldRef.current;
    if (!node) return;
    const { toPng } = await import('html-to-image');
    const l = layoutRef.current;
    const pixelRatio = clamp(8000 / Math.max(l.width, l.height), 1, 3);
    const opts = {
      pixelRatio,
      backgroundColor: '#faf7f2',
      width: l.width,
      height: l.height,
      cacheBust: true,
      imagePlaceholder:
        'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
      filter: (n: Node) => !(n instanceof HTMLElement && n.dataset.noExport),
    };
    let url: string;
    try {
      url = await toPng(node, opts);
    } catch {
      url = await toPng(node, { ...opts, skipFonts: true });
    }
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
  }, []);

  useImperativeHandle(ref, () => ({ centerOn: (id) => centerNode(id ?? focusId, true), fit, exportPng }), [
    centerNode,
    fit,
    exportPng,
    focusId,
  ]);

  // re-centre on new focus / tree; otherwise keep the focused card where it is on screen
  const prev = useRef<{ focusId: string; key: string; x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    const n = layout.nodeMap.get(focusId);
    if (!n || !size.w) return;
    const p = prev.current;
    if (!p || p.key !== resetKey) {
      centerNode(focusId, false, 1);
    } else if (p.focusId !== focusId) {
      centerNode(focusId, true);
    } else if (p.x !== n.x || p.y !== n.y) {
      const dx = p.x - n.x;
      const dy = p.y - n.y;
      setView((v) => ({ ...v, x: v.x + dx * v.k, y: v.y + dy * v.k }));
    }
    prev.current = { focusId, key: resetKey, x: n.x, y: n.y };
  }, [layout, focusId, resetKey, size.w, centerNode]);

  // wheel zoom (needs a non-passive listener)
  useEffect(() => {
    const el = vpRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setSmooth(false);
      const rect = el.getBoundingClientRect();
      const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
      zoomAt(e.clientX - rect.left, e.clientY - rect.top, factor);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  /* pointer gestures: drag to pan, two fingers to pinch */
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef<{ sx: number; sy: number; vx: number; vy: number; moved: boolean } | null>(null);
  const pinch = useRef<number | null>(null);
  const suppressClick = useRef(false);

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    setSmooth(false);
    suppressClick.current = false;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 1) {
      drag.current = { sx: e.clientX, sy: e.clientY, vx: viewRef.current.x, vy: viewRef.current.y, moved: false };
    } else if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = Math.hypot(a.x - b.x, a.y - b.y);
      if (drag.current) drag.current.moved = true;
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const rect = vpRef.current!.getBoundingClientRect();
      zoomAt((a.x + b.x) / 2 - rect.left, (a.y + b.y) / 2 - rect.top, dist / pinch.current);
      pinch.current = dist;
      suppressClick.current = true;
      return;
    }
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (!d.moved && Math.hypot(dx, dy) > 5) {
      d.moved = true;
      try {
        vpRef.current?.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    }
    if (d.moved) {
      suppressClick.current = true;
      setView((v) => ({ ...v, x: d.vx + dx, y: d.vy + dy }));
    }
  };

  const endPointer = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (pointers.current.size === 0) {
      drag.current = null;
      window.setTimeout(() => (suppressClick.current = false), 0);
    } else if (pointers.current.size === 1) {
      const [r] = [...pointers.current.values()];
      drag.current = { sx: r.x, sy: r.y, vx: viewRef.current.x, vy: viewRef.current.y, moved: true };
    }
  };

  const focusNode = layout.nodeMap.get(focusId);
  const rect: ScreenRect | null = focusNode
    ? {
        left: view.x + focusNode.x * view.k,
        top: view.y + focusNode.y * view.k,
        width: layout.dims.w * view.k,
        height: layout.dims.h * view.k,
      }
    : null;

  const zoomCenter = (f: number) => {
    animate();
    zoomAt(size.w / 2, size.h / 2, f);
  };

  return (
    <div
      ref={vpRef}
      className="tree-grid relative h-full w-full touch-none select-none overflow-hidden"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endPointer}
      onPointerCancel={endPointer}
      onClickCapture={(e) => {
        if (suppressClick.current) {
          e.stopPropagation();
          suppressClick.current = false;
        }
      }}
      onClick={onBackgroundClick}
    >
      <div
        className="absolute left-0 top-0 origin-top-left will-change-transform"
        style={{
          transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`,
          transition: smooth ? 'transform 380ms cubic-bezier(.2,.8,.2,1)' : 'none',
        }}
      >
        <World
          ref={worldRef}
          layout={layout}
          data={data}
          settings={settings}
          focusId={focusId}
          menuOpen={menuOpen}
          editMode={editMode}
          onSelect={onSelect}
          onToggleUnion={onToggleUnion}
          onSwapUnions={onSwapUnions}
        />
      </div>

      {overlay?.({ rect, vw: size.w, vh: size.h })}

      {/* zoom controls */}
      <div
        className="absolute bottom-4 right-4 z-20 flex flex-col items-stretch overflow-hidden rounded-xl border border-stone-300 bg-white shadow-md"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        <button className="p-2.5 hover:bg-stone-100" title="Zoom in" onClick={() => zoomCenter(1.25)}>
          <Icon name="plus" size={18} />
        </button>
        <div className="border-y border-stone-200 py-1 text-center text-[11px] tabular-nums text-stone-500">
          {Math.round(view.k * 100)}%
        </div>
        <button className="p-2.5 hover:bg-stone-100" title="Zoom out" onClick={() => zoomCenter(0.8)}>
          <Icon name="minus" size={18} />
        </button>
        <button className="border-t border-stone-200 p-2.5 hover:bg-stone-100" title="Center on selected person" onClick={() => centerNode(focusId, true)}>
          <Icon name="target" size={18} />
        </button>
        <button className="border-t border-stone-200 p-2.5 hover:bg-stone-100" title="Fit whole tree" onClick={fit}>
          <Icon name="fit" size={18} />
        </button>
      </div>
    </div>
  );
});
