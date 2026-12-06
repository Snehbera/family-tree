import type { ParentChildLink, Person, TreeData, Union } from '../types';

export interface GraphIndex {
  /** unions a person is a partner in, sorted by displayOrder */
  unionsOfPerson: Map<string, Union[]>;
  /** child links of a union, sorted by displayOrder */
  linksOfUnion: Map<string, ParentChildLink[]>;
  /** links where the person is the child */
  parentLinksOfChild: Map<string, ParentChildLink[]>;
}

const byOrder = <T extends { displayOrder: number; id: string }>(a: T, b: T) =>
  a.displayOrder - b.displayOrder || a.id.localeCompare(b.id);

export function buildIndex(data: TreeData): GraphIndex {
  const unionsOfPerson = new Map<string, Union[]>();
  const linksOfUnion = new Map<string, ParentChildLink[]>();
  const parentLinksOfChild = new Map<string, ParentChildLink[]>();

  for (const u of Object.values(data.unions)) {
    for (const pid of u.partnerIds) {
      if (!data.persons[pid]) continue;
      const arr = unionsOfPerson.get(pid) ?? [];
      arr.push(u);
      unionsOfPerson.set(pid, arr);
    }
  }
  for (const arr of unionsOfPerson.values()) arr.sort(byOrder);

  for (const l of Object.values(data.links)) {
    if (!data.unions[l.unionId] || !data.persons[l.childId]) continue;
    const a = linksOfUnion.get(l.unionId) ?? [];
    a.push(l);
    linksOfUnion.set(l.unionId, a);
    const b = parentLinksOfChild.get(l.childId) ?? [];
    b.push(l);
    parentLinksOfChild.set(l.childId, b);
  }
  for (const arr of linksOfUnion.values()) {
    arr.sort((a, b) => {
      const d = a.displayOrder - b.displayOrder;
      if (d) return d;
      const so = (data.persons[a.childId]?.siblingOrder ?? 0) - (data.persons[b.childId]?.siblingOrder ?? 0);
      return so || a.id.localeCompare(b.id);
    });
  }
  return { unionsOfPerson, linksOfUnion, parentLinksOfChild };
}

/** Unions that are the parents of this child, sorted by union displayOrder. */
export function parentUnionsOf(data: TreeData, idx: GraphIndex, childId: string): Union[] {
  const links = idx.parentLinksOfChild.get(childId) ?? [];
  const seen = new Set<string>();
  const out: Union[] = [];
  for (const l of links) {
    const u = data.unions[l.unionId];
    if (u && !seen.has(u.id)) {
      seen.add(u.id);
      out.push(u);
    }
  }
  return out.sort(byOrder);
}

export function childrenOfUnion(idx: GraphIndex, unionId: string): ParentChildLink[] {
  return idx.linksOfUnion.get(unionId) ?? [];
}

/** All descendants (children, grandchildren...) of a person across all unions. */
export function descendantIds(data: TreeData, idx: GraphIndex, id: string): Set<string> {
  const out = new Set<string>();
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const u of idx.unionsOfPerson.get(cur) ?? []) {
      for (const l of idx.linksOfUnion.get(u.id) ?? []) {
        if (!out.has(l.childId)) {
          out.add(l.childId);
          stack.push(l.childId);
        }
      }
    }
  }
  return out;
}

export function ancestorIds(data: TreeData, idx: GraphIndex, id: string): Set<string> {
  const out = new Set<string>();
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const u of parentUnionsOf(data, idx, cur)) {
      for (const p of u.partnerIds) {
        if (!out.has(p)) {
          out.add(p);
          stack.push(p);
        }
      }
    }
  }
  return out;
}

export function personName(p: Person | undefined): string {
  return p?.fullName?.trim() || 'Unnamed';
}

/** "Alice & Bob" label for a union, optionally leaving one partner out. */
export function unionLabel(data: TreeData, u: Union, exceptId?: string): string {
  const names = u.partnerIds
    .filter((id) => id !== exceptId)
    .map((id) => personName(data.persons[id]));
  return names.length ? names.join(' & ') : 'No partner';
}

export function otherPartner(u: Union, id: string): string | undefined {
  return u.partnerIds.find((p) => p !== id);
}

export function searchPersons(data: TreeData, q: string, limit = 12): Person[] {
  const s = q.trim().toLowerCase();
  const all = Object.values(data.persons);
  const res = s ? all.filter((p) => p.fullName.toLowerCase().includes(s)) : all;
  return res.sort((a, b) => a.fullName.localeCompare(b.fullName)).slice(0, limit);
}
