import type { TreeData, UnionStatus, ViewSettings } from '../types';
import { buildIndex, childrenOfUnion, parentUnionsOf, type GraphIndex } from './graph';

/* ------------------------------------------------------------------ */
/* Card dimensions                                                     */
/* ------------------------------------------------------------------ */

export interface Dims {
  w: number;
  h: number;
  hGap: number; // gap between sibling blocks
  spouseGap: number; // gap between spouse cards in a row (holds the marriage icon)
  vGap: number; // gap between generation rows
  fontSize: number;
  line: number;
  avatar: number;
}

export function cardDims(s: ViewSettings): Dims {
  const preset = {
    compact: { w: 150, font: 11.5, line: 14, avatar: 30, pad: 14 },
    default: { w: 188, font: 13, line: 16, avatar: 40, pad: 18 },
    large: { w: 232, font: 15, line: 19, avatar: 52, pad: 22 },
  }[s.scale];
  let textH = preset.line * (s.twoLineName ? 2 : 1) + (preset.line - 2); // name + life-span line
  if (s.showAge) textH += preset.line - 2;
  if (s.showNotes) textH += (preset.line - 3) * 2 + 4;
  const h = Math.max(preset.avatar + preset.pad, textH + preset.pad);
  return {
    w: preset.w,
    h: Math.round(h),
    hGap: 40,
    spouseGap: 56,
    vGap: 92,
    fontSize: preset.font,
    line: preset.line,
    avatar: preset.avatar,
  };
}

/* ------------------------------------------------------------------ */
/* Output types                                                        */
/* ------------------------------------------------------------------ */

export interface PNode {
  id: string;
  x: number; // top-left
  y: number;
  isFocus: boolean;
}

export interface PUnion {
  id: string;
  x: number; // centre of marriage icon / anchor
  y: number;
  status: UnionStatus;
  hasIcon: boolean;
  /** swapping display order with this union is possible (reorder arrows) */
  swapWithId?: string;
}

export interface PEdge {
  key: string;
  unionId: string;
  kind: 'marriage' | 'biological' | 'adoptive';
  status?: UnionStatus;
  points: number[][];
}

export interface Layout {
  nodes: PNode[];
  unions: PUnion[];
  edges: PEdge[];
  width: number;
  height: number;
  dims: Dims;
  nodeMap: Map<string, PNode>;
}

interface Block {
  width: number;
  rootX: number; // x-centre of the root person's card
  rowLeft: number; // x of the root person's row (cards incl. spouses)
  rowWidth: number;
  nodes: PNode[];
  unions: PUnion[];
  edges: PEdge[];
}

interface Anchor {
  unionId: string;
  x: number;
  y: number; // y where child lines start
  rowBottom: number;
}

interface ParentRow {
  width: number;
  anchors: Anchor[];
  nodes: PNode[];
  unions: PUnion[];
  edges: PEdge[];
}

interface Ctx {
  data: TreeData;
  idx: GraphIndex;
  d: Dims;
  pitch: number;
  placed: Set<string>;
  childSpouses: boolean;
}

const shift = (
  b: { nodes: PNode[]; unions: PUnion[]; edges: PEdge[]; rootX?: number; rowLeft?: number },
  dx: number,
) => {
  if (!dx) return;
  for (const n of b.nodes) n.x += dx;
  for (const u of b.unions) u.x += dx;
  for (const e of b.edges) for (const p of e.points) p[0] += dx;
  if (b.rootX !== undefined) b.rootX += dx;
  if (b.rowLeft !== undefined) b.rowLeft += dx;
};

const genY = (ctx: Ctx, gen: number) => gen * ctx.pitch;
const busOffset = (ctx: Ctx) => Math.round(ctx.d.vGap * 0.62);

/* ------------------------------------------------------------------ */
/* Descendants (person + spouses on a row, children below)             */
/* ------------------------------------------------------------------ */

function descBlock(
  ctx: Ctx,
  pid: string,
  depthLeft: number,
  includeSpouses: boolean,
  gen: number,
  isFocus: boolean,
): Block {
  const { data, idx, d } = ctx;
  ctx.placed.add(pid);
  const y = genY(ctx, gen);
  const rowBottom = y + d.h;
  const yMid = y + d.h / 2;

  const unions = includeSpouses ? (idx.unionsOfPerson.get(pid) ?? []) : [];
  const k = unions.length;
  // first spouse on the left when there are several; otherwise everyone on the right
  const leftCount = k >= 2 ? 1 : 0;

  type Item = { id: string; unionId?: string; self: boolean };
  const spouseOf = new Map<string, string>(); // unionId -> shown spouse id
  for (const u of unions) {
    const other = u.partnerIds.find((p) => p !== pid);
    if (other && data.persons[other] && !ctx.placed.has(other)) {
      ctx.placed.add(other);
      spouseOf.set(u.id, other);
    }
  }
  const left: Item[] = [];
  const right: Item[] = [];
  unions.forEach((u, i) => {
    const sid = spouseOf.get(u.id);
    if (!sid) return;
    (i < leftCount ? left : right).push({ id: sid, unionId: u.id, self: false });
  });
  const items: Item[] = [...left, { id: pid, self: true }, ...right];
  const stride = d.w + d.spouseGap;
  const rowWidth = items.length * d.w + (items.length - 1) * d.spouseGap;
  const selfIdx = left.length;
  const cardX = (i: number) => i * stride; // relative to row start
  const indexOfSpouse = (unionId: string) => items.findIndex((it) => it.unionId === unionId);

  const nodes: PNode[] = items.map((it, i) => ({ id: it.id, x: cardX(i), y, isFocus: isFocus && it.self }));
  const pUnions: PUnion[] = [];
  const edges: PEdge[] = [];

  // anchors per union (row-relative)
  const anchorOf = new Map<string, { x: number; y: number }>();
  let bracketLvl = 0;
  unions.forEach((u, i) => {
    const si = indexOfSpouse(u.id);
    const pcx = cardX(selfIdx) + d.w / 2;
    if (si < 0) {
      anchorOf.set(u.id, { x: pcx, y: rowBottom });
      pUnions.push({
        id: u.id,
        x: pcx,
        y: rowBottom,
        status: u.status,
        hasIcon: false,
        swapWithId: unions[i + 1]?.id,
      });
      return;
    }
    const scx = cardX(si) + d.w / 2;
    if (Math.abs(si - selfIdx) === 1) {
      const leftCard = Math.min(si, selfIdx);
      const x1 = cardX(leftCard) + d.w;
      const x2 = cardX(leftCard + 1);
      const ax = (x1 + x2) / 2;
      edges.push({ key: `m-${u.id}`, unionId: u.id, kind: 'marriage', status: u.status, points: [[x1, yMid], [x2, yMid]] });
      anchorOf.set(u.id, { x: ax, y: yMid });
      pUnions.push({ id: u.id, x: ax, y: yMid, status: u.status, hasIcon: true, swapWithId: unions[i + 1]?.id });
    } else {
      const by = rowBottom + 12 + bracketLvl * 9;
      bracketLvl++;
      const ax = (pcx + scx) / 2;
      edges.push({
        key: `m-${u.id}`,
        unionId: u.id,
        kind: 'marriage',
        status: u.status,
        points: [[pcx, rowBottom], [pcx, by], [scx, by], [scx, rowBottom]],
      });
      anchorOf.set(u.id, { x: ax, y: by });
      pUnions.push({ id: u.id, x: ax, y: by, status: u.status, hasIcon: true, swapWithId: unions[i + 1]?.id });
    }
  });

  // children
  type Cluster = { unionId: string; subs: { block: Block; childId: string; relation: 'biological' | 'adoptive'; x: number }[]; width: number };
  const clusters: Cluster[] = [];
  if (depthLeft > 0 && includeSpouses) {
    // order clusters like the spouses appear left -> right
    const ordered = [...unions].sort((a, b) => {
      const ia = indexOfSpouse(a.id);
      const ib = indexOfSpouse(b.id);
      const sa = ia < 0 ? selfIdx : ia;
      const sb = ib < 0 ? selfIdx : ib;
      return sa - sb;
    });
    for (const u of ordered) {
      const subs: Cluster['subs'] = [];
      let cx = 0;
      for (const l of childrenOfUnion(idx, u.id)) {
        if (ctx.placed.has(l.childId) || !data.persons[l.childId]) continue;
        const block = descBlock(ctx, l.childId, depthLeft - 1, depthLeft - 1 > 0 ? true : ctx.childSpouses, gen + 1, false);
        subs.push({ block, childId: l.childId, relation: l.relationType, x: cx });
        cx += block.width + d.hGap;
      }
      if (subs.length) clusters.push({ unionId: u.id, subs, width: cx - d.hGap });
    }
  }
  const clusterGap = d.hGap * 1.5;
  const childrenWidth = clusters.length
    ? clusters.reduce((s, c) => s + c.width, 0) + clusterGap * (clusters.length - 1)
    : 0;

  const width = Math.max(rowWidth, childrenWidth);
  const rowLeft = (width - rowWidth) / 2;
  const childLeft = (width - childrenWidth) / 2;

  // move row items & anchors into block coordinates
  for (const n of nodes) n.x += rowLeft;
  for (const e of edges) for (const p of e.points) p[0] += rowLeft;
  for (const u of pUnions) u.x += rowLeft;
  for (const a of anchorOf.values()) a.x += rowLeft;

  // place children
  const childTop = genY(ctx, gen + 1);
  let off = childLeft;
  const busY = Math.max(rowBottom + busOffset(ctx), 0);
  for (const c of clusters) {
    const an = anchorOf.get(c.unionId)!;
    for (const s of c.subs) {
      const dx = off + s.x;
      shift(s.block, dx);
      nodes.push(...s.block.nodes);
      pUnions.push(...s.block.unions);
      edges.push(...s.block.edges);
      const cxm = s.block.rootX;
      const by = Math.max(busY, an.y + 14);
      edges.push({
        key: `c-${c.unionId}-${s.childId}`,
        unionId: c.unionId,
        kind: s.relation,
        points: [[an.x, an.y], [an.x, by], [cxm, by], [cxm, childTop]],
      });
    }
    off += c.width + clusterGap;
  }

  return {
    width,
    rootX: cardX(selfIdx) + rowLeft + d.w / 2,
    rowLeft,
    rowWidth,
    nodes,
    unions: pUnions,
    edges,
  };
}

/* ------------------------------------------------------------------ */
/* Ancestors                                                           */
/* ------------------------------------------------------------------ */

/** The parent unions above `pid` (generation `gen`) as a row at generation gen-1. */
function parentRow(ctx: Ctx, pid: string, depthLeft: number, gen: number): ParentRow {
  const { data, idx, d } = ctx;
  const row: ParentRow = { width: 0, anchors: [], nodes: [], unions: [], edges: [] };
  if (depthLeft <= 0) return row;

  const pgen = gen - 1;
  const y = genY(ctx, pgen);
  const rowBottom = y + d.h;
  const yMid = y + d.h / 2;
  const unions = parentUnionsOf(data, idx, pid);

  let x = 0;
  unions.forEach((u, ui) => {
    const partners = u.partnerIds.filter((p) => data.persons[p] && !ctx.placed.has(p));
    if (!partners.length) return;
    partners.forEach((p) => ctx.placed.add(p));
    const subs = partners.map((p) => ancBlock(ctx, p, depthLeft - 1, pgen));
    let sx = x;
    const centers: number[] = [];
    for (const s of subs) {
      shift(s, sx);
      row.nodes.push(...s.nodes);
      row.unions.push(...s.unions);
      row.edges.push(...s.edges);
      centers.push(s.rootX);
      sx += s.width + d.hGap;
    }
    const unionWidth = sx - d.hGap - x;
    const nextUnion = unions[ui + 1];
    if (centers.length === 2) {
      const ax = (centers[0] + centers[1]) / 2;
      row.edges.push({
        key: `m-${u.id}`,
        unionId: u.id,
        kind: 'marriage',
        status: u.status,
        points: [[centers[0] + d.w / 2, yMid], [centers[1] - d.w / 2, yMid]],
      });
      row.unions.push({ id: u.id, x: ax, y: yMid, status: u.status, hasIcon: true, swapWithId: nextUnion?.id });
      row.anchors.push({ unionId: u.id, x: ax, y: yMid, rowBottom });
    } else {
      row.unions.push({ id: u.id, x: centers[0], y: rowBottom, status: u.status, hasIcon: false, swapWithId: nextUnion?.id });
      row.anchors.push({ unionId: u.id, x: centers[0], y: rowBottom, rowBottom });
    }
    x += unionWidth + d.hGap * 1.5;
  });
  row.width = Math.max(0, x - d.hGap * 1.5);
  return row;
}

function edgeFromAnchor(ctx: Ctx, a: Anchor, childCx: number, childTop: number, kind: 'biological' | 'adoptive'): PEdge {
  const by = Math.max(a.rowBottom + busOffset(ctx), a.y + 14);
  return {
    key: `c-${a.unionId}-${Math.round(childCx)}-${Math.round(childTop)}`,
    unionId: a.unionId,
    kind,
    points: [[a.x, a.y], [a.x, by], [childCx, by], [childCx, childTop]],
  };
}

function ancBlock(ctx: Ctx, pid: string, depthLeft: number, gen: number): Block {
  const { d, data, idx } = ctx;
  const row = parentRow(ctx, pid, depthLeft, gen);
  const y = genY(ctx, gen);
  if (!row.anchors.length) {
    return {
      width: d.w,
      rootX: d.w / 2,
      rowLeft: 0,
      rowWidth: d.w,
      nodes: [{ id: pid, x: 0, y, isFocus: false }],
      unions: [],
      edges: [],
    };
  }
  const first = row.anchors[0].x;
  const last = row.anchors[row.anchors.length - 1].x;
  const cx = (first + last) / 2;
  const width = Math.max(row.width, d.w);
  const nodes = [...row.nodes, { id: pid, x: cx - d.w / 2, y, isFocus: false }];
  const edges = [...row.edges];
  const links = idx.parentLinksOfChild.get(pid) ?? [];
  for (const a of row.anchors) {
    const l = links.find((x) => x.unionId === a.unionId);
    edges.push(edgeFromAnchor(ctx, a, cx, y, l?.relationType ?? 'biological'));
  }
  void data;
  return { width, rootX: cx, rowLeft: cx - d.w / 2, rowWidth: d.w, nodes, unions: row.unions, edges };
}

/* ------------------------------------------------------------------ */
/* Focus-centric layout                                                */
/* ------------------------------------------------------------------ */

export function computeLayout(data: TreeData, focusId: string, settings: ViewSettings): Layout {
  const d = cardDims(settings);
  const idx = buildIndex(data);
  const ctx: Ctx = {
    data,
    idx,
    d,
    pitch: d.h + d.vGap,
    placed: new Set(),
    childSpouses: settings.descendantMode !== 'children',
  };
  const empty: Layout = { nodes: [], unions: [], edges: [], width: 0, height: 0, dims: d, nodeMap: new Map() };
  if (!data.persons[focusId]) return empty;

  const maxDesc = { children: 1, children_spouses: 1, grandchildren: 2, unlimited: Infinity }[settings.descendantMode];
  const maxAnc = settings.ancestorDepth === 0 ? Infinity : settings.ancestorDepth;

  // 1. focus person, spouses and descendants
  const focus = descBlock(ctx, focusId, maxDesc, true, 0, true);
  // 2. ancestors (parent unions of the focus)
  const parents = parentRow(ctx, focusId, maxAnc, 0);

  // 3. row 0: children of the parent unions (focus + siblings)
  type Item = { id: string; width: number; isFocus: boolean };
  const clusters: { anchor: Anchor; items: Item[] }[] = [];
  let focusPlaced = false;
  const focusLinksUnions = new Set((idx.parentLinksOfChild.get(focusId) ?? []).map((l) => l.unionId));
  for (const a of parents.anchors) {
    const items: Item[] = [];
    for (const l of childrenOfUnion(idx, a.unionId)) {
      if (l.childId === focusId) {
        if (!focusPlaced) {
          items.push({ id: focusId, width: focus.rowWidth, isFocus: true });
          focusPlaced = true;
        }
      } else if (!ctx.placed.has(l.childId) && data.persons[l.childId]) {
        ctx.placed.add(l.childId);
        items.push({ id: l.childId, width: d.w, isFocus: false });
      }
    }
    clusters.push({ anchor: a, items });
  }
  if (!focusPlaced) clusters.push({ anchor: undefined as unknown as Anchor, items: [{ id: focusId, width: focus.rowWidth, isFocus: true }] });

  const rowItems: { id: string; x: number; width: number; isFocus: boolean }[] = [];
  let rx = 0;
  const clusterGap = d.hGap * 2;
  clusters.forEach((c, ci) => {
    c.items.forEach((it, ii) => {
      rowItems.push({ id: it.id, x: rx, width: it.width, isFocus: it.isFocus });
      rx += it.width + (ii < c.items.length - 1 ? d.hGap : 0);
    });
    if (c.items.length && ci < clusters.length - 1) rx += clusterGap;
  });
  const row0Width = Math.max(rx, 0);

  let row0Left = 0;
  if (parents.anchors.length) {
    const mid = (parents.anchors[0].x + parents.anchors[parents.anchors.length - 1].x) / 2;
    row0Left = mid - row0Width / 2;
  }

  const nodes: PNode[] = [];
  const pUnions: PUnion[] = [];
  const edges: PEdge[] = [];
  const row0Y = 0;

  for (const it of rowItems) {
    if (it.isFocus) {
      shift(focus, row0Left + it.x - focus.rowLeft);
    } else {
      nodes.push({ id: it.id, x: row0Left + it.x, y: row0Y, isFocus: false });
    }
  }
  nodes.push(...focus.nodes, ...parents.nodes);
  pUnions.push(...focus.unions, ...parents.unions);
  edges.push(...focus.edges, ...parents.edges);

  // edges parents -> row 0 children
  const posOf = new Map<string, number>(); // child id -> centre x
  for (const n of nodes) if (n.y === row0Y) posOf.set(n.id, n.x + d.w / 2);
  posOf.set(focusId, focus.rootX);
  for (const a of parents.anchors) {
    for (const l of childrenOfUnion(idx, a.unionId)) {
      const cx = posOf.get(l.childId);
      if (cx === undefined) continue;
      if (l.childId === focusId && !focusLinksUnions.has(a.unionId)) continue;
      edges.push(edgeFromAnchor(ctx, a, cx, row0Y, l.relationType));
    }
  }

  // normalise coordinates so everything is positive with padding
  const pad = 48;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const n of nodes) {
    minX = Math.min(minX, n.x);
    maxX = Math.max(maxX, n.x + d.w);
    minY = Math.min(minY, n.y);
    maxY = Math.max(maxY, n.y + d.h);
  }
  for (const e of edges) {
    for (const p of e.points) {
      minX = Math.min(minX, p[0]);
      maxX = Math.max(maxX, p[0]);
      maxY = Math.max(maxY, p[1]);
    }
  }
  const dx = pad - minX;
  const dy = pad - minY;
  for (const n of nodes) {
    n.x += dx;
    n.y += dy;
  }
  for (const u of pUnions) {
    u.x += dx;
    u.y += dy;
  }
  for (const e of edges)
    for (const p of e.points) {
      p[0] += dx;
      p[1] += dy;
    }

  // paint order: adoptive, biological, marriage
  const rank = { adoptive: 0, biological: 1, marriage: 2 } as const;
  edges.sort((a, b) => rank[a.kind] - rank[b.kind]);

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  return {
    nodes,
    unions: pUnions,
    edges,
    width: maxX - minX + pad * 2,
    height: maxY - minY + pad * 2,
    dims: d,
    nodeMap,
  };
}

/** Round-cornered SVG path through the given points (orthogonal connectors). */
export function roundedPath(points: number[][], r = 10): string {
  if (points.length < 2) return '';
  let dpath = `M ${points[0][0]} ${points[0][1]}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = points[i - 1];
    const [cx, cy] = points[i];
    const [nx, ny] = points[i + 1];
    const l1 = Math.hypot(cx - px, cy - py);
    const l2 = Math.hypot(nx - cx, ny - cy);
    const rr = Math.min(r, l1 / 2, l2 / 2);
    if (rr < 0.5 || l1 === 0 || l2 === 0) {
      dpath += ` L ${cx} ${cy}`;
      continue;
    }
    const ax = cx - ((cx - px) / l1) * rr;
    const ay = cy - ((cy - py) / l1) * rr;
    const bx = cx + ((nx - cx) / l2) * rr;
    const by = cy + ((ny - cy) / l2) * rr;
    dpath += ` L ${ax} ${ay} Q ${cx} ${cy} ${bx} ${by}`;
  }
  const last = points[points.length - 1];
  dpath += ` L ${last[0]} ${last[1]}`;
  return dpath;
}
