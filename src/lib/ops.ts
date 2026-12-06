import {
  collection,
  doc,
  getDocs,
  setDoc,
  writeBatch,
  type DocumentReference,
  type WriteBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import {
  ancestorIds,
  buildIndex,
  descendantIds,
  parentUnionsOf,
} from './graph';
import type {
  Gender,
  ParentChildLink,
  Person,
  RelationType,
  TreeBackup,
  TreeData,
  Union,
} from '../types';
import { emptyTreeData } from '../types';

/* ------------------------------------------------------------------ */
/* References                                                          */
/* ------------------------------------------------------------------ */

export interface Ctx {
  uid: string;
  treeId: string;
  /** current in-memory snapshot of the tree (from the realtime listeners) */
  data: TreeData;
}

type SubName = 'persons' | 'unions' | 'parentChildLinks' | 'snapshots';

const treesCol = (uid: string) => collection(db, 'users', uid, 'trees');
const treeRef = (uid: string, treeId: string) => doc(db, 'users', uid, 'trees', treeId);
export const subCol = (uid: string, treeId: string, name: SubName) =>
  collection(db, 'users', uid, 'trees', treeId, name);
const subDoc = (uid: string, treeId: string, name: SubName, id: string) =>
  doc(db, 'users', uid, 'trees', treeId, name, id);
const newId = (uid: string, treeId: string, name: SubName) => doc(subCol(uid, treeId, name)).id;

/** Collects writes and commits them in batches of <= 400 (Firestore limit is 500). */
class Writer {
  private ops: ((b: WriteBatch) => void)[] = [];
  constructor(private uid: string, private treeId: string) {}
  set(ref: DocumentReference, data: object) {
    this.ops.push((b) => b.set(ref, data));
  }
  update(ref: DocumentReference, data: object) {
    this.ops.push((b) => b.update(ref, data));
  }
  delete(ref: DocumentReference) {
    this.ops.push((b) => b.delete(ref));
  }
  person(p: Person) {
    this.set(subDoc(this.uid, this.treeId, 'persons', p.id), p);
  }
  union(u: Union) {
    this.set(subDoc(this.uid, this.treeId, 'unions', u.id), u);
  }
  link(l: ParentChildLink) {
    this.set(subDoc(this.uid, this.treeId, 'parentChildLinks', l.id), l);
  }
  delPerson(id: string) {
    this.delete(subDoc(this.uid, this.treeId, 'persons', id));
  }
  delUnion(id: string) {
    this.delete(subDoc(this.uid, this.treeId, 'unions', id));
  }
  delLink(id: string) {
    this.delete(subDoc(this.uid, this.treeId, 'parentChildLinks', id));
  }
  async commit(touch = true) {
    if (touch) this.update(treeRef(this.uid, this.treeId), { updatedAt: Date.now() });
    for (let i = 0; i < this.ops.length; i += 400) {
      const batch = writeBatch(db);
      for (const op of this.ops.slice(i, i + 400)) op(batch);
      await batch.commit();
    }
    this.ops = [];
  }
}

/* ------------------------------------------------------------------ */
/* Builders                                                            */
/* ------------------------------------------------------------------ */

const nextPersonOrder = (data: TreeData) =>
  Object.values(data.persons).reduce((m, p) => Math.max(m, p.siblingOrder + 1), 0);
const nextUnionOrder = (data: TreeData) =>
  Object.values(data.unions).reduce((m, u) => Math.max(m, u.displayOrder + 1), 0);
const nextLinkOrder = (data: TreeData, unionId: string) =>
  Object.values(data.links)
    .filter((l) => l.unionId === unionId)
    .reduce((m, l) => Math.max(m, l.displayOrder + 1), 0);

export function makePerson(id: string, fullName: string, gender: Gender, siblingOrder: number): Person {
  return {
    id,
    fullName: fullName.trim() || 'Unnamed',
    gender,
    birthDate: '',
    deathDate: '',
    isLiving: true,
    photoUrl: '',
    customNotes: '',
    siblingOrder,
  };
}

/* ------------------------------------------------------------------ */
/* Tree manager                                                        */
/* ------------------------------------------------------------------ */

/**
 * Returns the new id immediately (so the UI can switch to it at once); `done` resolves when the
 * server has acknowledged the write. Local listeners see the change straight away, even offline.
 */
export function createTree(uid: string, name: string): { id: string; done: Promise<void> } {
  const ref = doc(treesCol(uid));
  const now = Date.now();
  const done = setDoc(ref, { name: name.trim() || 'Untitled tree', createdAt: now, updatedAt: now });
  return { id: ref.id, done };
}

export async function renameTree(uid: string, treeId: string, name: string) {
  const w = new Writer(uid, treeId);
  w.update(treeRef(uid, treeId), { name: name.trim() || 'Untitled tree' });
  await w.commit();
}

async function deleteCollection(uid: string, treeId: string, name: SubName) {
  const snap = await getDocs(subCol(uid, treeId, name));
  for (let i = 0; i < snap.docs.length; i += 400) {
    const b = writeBatch(db);
    snap.docs.slice(i, i + 400).forEach((d) => b.delete(d.ref));
    await b.commit();
  }
}

async function deleteSnapshotDocs(uid: string, treeId: string) {
  const snaps = await getDocs(subCol(uid, treeId, 'snapshots'));
  for (const s of snaps.docs) {
    const chunks = await getDocs(collection(s.ref, 'chunks'));
    for (let i = 0; i < chunks.docs.length; i += 400) {
      const b = writeBatch(db);
      chunks.docs.slice(i, i + 400).forEach((d) => b.delete(d.ref));
      await b.commit();
    }
    const b = writeBatch(db);
    b.delete(s.ref);
    await b.commit();
  }
}

export async function deleteTree(uid: string, treeId: string) {
  await deleteCollection(uid, treeId, 'parentChildLinks');
  await deleteCollection(uid, treeId, 'unions');
  await deleteCollection(uid, treeId, 'persons');
  await deleteSnapshotDocs(uid, treeId);
  const b = writeBatch(db);
  b.delete(treeRef(uid, treeId));
  await b.commit();
}

export async function fetchTreeData(uid: string, treeId: string): Promise<TreeData> {
  const [p, u, l] = await Promise.all([
    getDocs(subCol(uid, treeId, 'persons')),
    getDocs(subCol(uid, treeId, 'unions')),
    getDocs(subCol(uid, treeId, 'parentChildLinks')),
  ]);
  const data = emptyTreeData();
  p.forEach((d) => (data.persons[d.id] = { ...(d.data() as Person), id: d.id }));
  u.forEach((d) => (data.unions[d.id] = { ...(d.data() as Union), id: d.id }));
  l.forEach((d) => (data.links[d.id] = { ...(d.data() as ParentChildLink), id: d.id }));
  return data;
}

export function toBackup(name: string, data: TreeData): TreeBackup {
  return {
    app: 'family-tree',
    version: 1,
    name,
    exportedAt: new Date().toISOString(),
    persons: Object.values(data.persons),
    unions: Object.values(data.unions),
    parentChildLinks: Object.values(data.links),
  };
}

export async function exportTree(uid: string, treeId: string, name: string): Promise<TreeBackup> {
  return toBackup(name, await fetchTreeData(uid, treeId));
}

const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d);
const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** Validates + normalises a backup file; throws a readable Error on bad input. */
export function parseBackup(raw: unknown): { name: string; data: TreeData } {
  const b = raw as Partial<TreeBackup> | null;
  if (!b || typeof b !== 'object' || !Array.isArray(b.persons) || !Array.isArray(b.unions) || !Array.isArray(b.parentChildLinks)) {
    throw new Error('This file is not a Family Tree backup.');
  }
  const data = emptyTreeData();
  for (const p of b.persons as Partial<Person>[]) {
    if (!p || typeof p.id !== 'string') continue;
    data.persons[p.id] = {
      id: p.id,
      fullName: str(p.fullName, 'Unnamed'),
      gender: p.gender === 'male' || p.gender === 'female' ? p.gender : 'other',
      birthDate: str(p.birthDate),
      deathDate: str(p.deathDate),
      isLiving: p.isLiving !== false,
      photoUrl: str(p.photoUrl),
      customNotes: str(p.customNotes),
      siblingOrder: num(p.siblingOrder),
    };
  }
  for (const u of b.unions as Partial<Union>[]) {
    if (!u || typeof u.id !== 'string' || !Array.isArray(u.partnerIds)) continue;
    const partners = u.partnerIds.filter((x): x is string => typeof x === 'string' && !!data.persons[x]).slice(0, 2);
    if (!partners.length) continue;
    data.unions[u.id] = {
      id: u.id,
      partnerIds: partners,
      status: u.status === 'divorced' ? 'divorced' : 'married',
      displayOrder: num(u.displayOrder),
    };
  }
  for (const l of b.parentChildLinks as Partial<ParentChildLink>[]) {
    if (!l || typeof l.id !== 'string') continue;
    if (!l.unionId || !l.childId || !data.unions[l.unionId] || !data.persons[l.childId]) continue;
    data.links[l.id] = {
      id: l.id,
      unionId: l.unionId,
      childId: l.childId,
      relationType: l.relationType === 'adoptive' ? 'adoptive' : 'biological',
      displayOrder: num(l.displayOrder),
    };
  }
  if (!Object.keys(data.persons).length) throw new Error('The backup contains no people.');
  return { name: str(b.name, 'Imported tree'), data };
}

async function writeWholeTree(uid: string, treeId: string, data: TreeData) {
  const w = new Writer(uid, treeId);
  Object.values(data.persons).forEach((p) => w.person(p));
  Object.values(data.unions).forEach((u) => w.union(u));
  Object.values(data.links).forEach((l) => w.link(l));
  await w.commit();
}

/** Throws synchronously if the file is invalid; otherwise returns the new tree id + a completion promise. */
export function importTree(uid: string, raw: unknown, nameOverride?: string): { id: string; done: Promise<void> } {
  const { name, data } = parseBackup(raw);
  const created = createTree(uid, nameOverride || name);
  const done = created.done.then(() => writeWholeTree(uid, created.id, data));
  return { id: created.id, done };
}

/* ------------------------------------------------------------------ */
/* Snapshots (manual, versioned backups stored in Firestore)           */
/* ------------------------------------------------------------------ */

const CHUNK = 200_000; // characters; keeps each doc far below Firestore's 1 MiB limit

export interface SnapshotMeta {
  id: string;
  label: string;
  createdAt: number;
  chunkCount: number;
  personCount: number;
}

export async function saveSnapshot(c: Ctx, label: string): Promise<void> {
  const json = JSON.stringify(c.data);
  const chunks: string[] = [];
  for (let i = 0; i < json.length; i += CHUNK) chunks.push(json.slice(i, i + CHUNK));
  const id = newId(c.uid, c.treeId, 'snapshots');
  const sref = subDoc(c.uid, c.treeId, 'snapshots', id);
  const b = writeBatch(db);
  chunks.forEach((text, i) => b.set(doc(collection(sref, 'chunks'), String(i).padStart(4, '0')), { i, text }));
  await b.commit();
  await setDoc(sref, {
    label: label.trim() || new Date().toLocaleString(),
    createdAt: Date.now(),
    chunkCount: chunks.length,
    personCount: Object.keys(c.data.persons).length,
  });
}

export async function deleteSnapshot(uid: string, treeId: string, snapId: string) {
  const sref = subDoc(uid, treeId, 'snapshots', snapId);
  const chunks = await getDocs(collection(sref, 'chunks'));
  const b = writeBatch(db);
  chunks.forEach((d) => b.delete(d.ref));
  b.delete(sref);
  await b.commit();
}

export async function restoreSnapshot(c: Ctx, snap: SnapshotMeta): Promise<void> {
  const chunks = await getDocs(collection(subDoc(c.uid, c.treeId, 'snapshots', snap.id), 'chunks'));
  const text = chunks.docs
    .map((d) => d.data() as { i: number; text: string })
    .sort((a, b) => a.i - b.i)
    .map((x) => x.text)
    .join('');
  const restored = JSON.parse(text) as TreeData;
  const w = new Writer(c.uid, c.treeId);
  Object.keys(c.data.links).forEach((id) => w.delLink(id));
  Object.keys(c.data.unions).forEach((id) => w.delUnion(id));
  Object.keys(c.data.persons).forEach((id) => w.delPerson(id));
  await w.commit(false);
  const w2 = new Writer(c.uid, c.treeId);
  Object.values(restored.persons).forEach((p) => w2.person(p));
  Object.values(restored.unions).forEach((u) => w2.union(u));
  Object.values(restored.links).forEach((l) => w2.link(l));
  await w2.commit();
}

/* ------------------------------------------------------------------ */
/* People                                                              */
/* ------------------------------------------------------------------ */

export async function addFirstPerson(c: Ctx, name: string, gender: Gender): Promise<string> {
  const id = newId(c.uid, c.treeId, 'persons');
  const w = new Writer(c.uid, c.treeId);
  w.person(makePerson(id, name, gender, nextPersonOrder(c.data)));
  await w.commit();
  return id;
}

export async function savePerson(c: Ctx, id: string, patch: Partial<Person>) {
  const cur = c.data.persons[id];
  if (!cur) throw new Error('Person no longer exists.');
  const next: Person = { ...cur, ...patch, id };
  next.fullName = next.fullName.trim() || 'Unnamed';
  if (next.isLiving) next.deathDate = '';
  const w = new Writer(c.uid, c.treeId);
  w.person(next);
  await w.commit();
}

/* ------------------------------------------------------------------ */
/* Add relatives                                                       */
/* ------------------------------------------------------------------ */

/** Adds a father + mother union above the child. If the child already has parents the new pair is adoptive. */
export async function addParents(c: Ctx, childId: string, fatherName: string, motherName: string): Promise<string> {
  const idx = buildIndex(c.data);
  const relation: RelationType = parentUnionsOf(c.data, idx, childId).length ? 'adoptive' : 'biological';
  const fId = newId(c.uid, c.treeId, 'persons');
  const mId = newId(c.uid, c.treeId, 'persons');
  const uId = newId(c.uid, c.treeId, 'unions');
  const lId = newId(c.uid, c.treeId, 'parentChildLinks');
  const order = nextPersonOrder(c.data);
  const w = new Writer(c.uid, c.treeId);
  w.person(makePerson(fId, fatherName || 'Unknown father', 'male', order));
  w.person(makePerson(mId, motherName || 'Unknown mother', 'female', order + 1));
  w.union({ id: uId, partnerIds: [fId, mId], status: 'married', displayOrder: nextUnionOrder(c.data) });
  w.link({ id: lId, unionId: uId, childId, relationType: relation, displayOrder: 0 });
  await w.commit();
  return fId;
}

export async function addSpouse(c: Ctx, personId: string, name: string, gender: Gender): Promise<string> {
  const sId = newId(c.uid, c.treeId, 'persons');
  const uId = newId(c.uid, c.treeId, 'unions');
  const w = new Writer(c.uid, c.treeId);
  w.person(makePerson(sId, name || 'Unknown spouse', gender, nextPersonOrder(c.data)));
  w.union({ id: uId, partnerIds: [personId, sId], status: 'married', displayOrder: nextUnionOrder(c.data) });
  await w.commit();
  return sId;
}

/**
 * Adds a child under a union. Pass unionId = 'solo:<personId>' to create a single-parent family
 * for that person (reuses an existing single-parent union if there is one).
 */
export async function addChild(
  c: Ctx,
  unionChoice: string,
  name: string,
  gender: Gender,
  relation: RelationType = 'biological',
): Promise<string> {
  const w = new Writer(c.uid, c.treeId);
  let unionId = unionChoice;
  if (unionChoice.startsWith('solo:')) {
    const pid = unionChoice.slice(5);
    const existing = Object.values(c.data.unions).find((u) => u.partnerIds.length === 1 && u.partnerIds[0] === pid);
    if (existing) unionId = existing.id;
    else {
      unionId = newId(c.uid, c.treeId, 'unions');
      w.union({ id: unionId, partnerIds: [pid], status: 'married', displayOrder: nextUnionOrder(c.data) });
    }
  }
  const cId = newId(c.uid, c.treeId, 'persons');
  const lId = newId(c.uid, c.treeId, 'parentChildLinks');
  const order = nextLinkOrder(c.data, unionId);
  w.person(makePerson(cId, name || 'Unnamed child', gender, order));
  w.link({ id: lId, unionId, childId: cId, relationType: relation, displayOrder: order });
  await w.commit();
  return cId;
}

/* ------------------------------------------------------------------ */
/* Link existing people                                                */
/* ------------------------------------------------------------------ */

export async function linkSpouse(c: Ctx, personId: string, otherId: string): Promise<void> {
  if (personId === otherId) throw new Error('A person cannot be their own spouse.');
  const dup = Object.values(c.data.unions).some(
    (u) => u.partnerIds.length === 2 && u.partnerIds.includes(personId) && u.partnerIds.includes(otherId),
  );
  if (dup) throw new Error('These two people are already linked as spouses.');
  const uId = newId(c.uid, c.treeId, 'unions');
  const w = new Writer(c.uid, c.treeId);
  w.union({ id: uId, partnerIds: [personId, otherId], status: 'married', displayOrder: nextUnionOrder(c.data) });
  await w.commit();
}

export type ParentTarget =
  | { mode: 'new' } // new single-parent union containing just the chosen person
  | { mode: 'extend'; unionId: string } // add the chosen person as 2nd partner of an existing single-parent union
  | { mode: 'existing'; unionId: string }; // use an existing union (the chosen person is a partner) as the parents

export async function linkParent(
  c: Ctx,
  childId: string,
  parentId: string,
  target: ParentTarget,
  relation: RelationType,
): Promise<void> {
  if (childId === parentId) throw new Error('A person cannot be their own parent.');
  const idx = buildIndex(c.data);
  const forbidden = descendantIds(c.data, idx, childId);
  const involved = new Set<string>([parentId]);
  if (target.mode !== 'new') c.data.unions[target.unionId]?.partnerIds.forEach((p) => involved.add(p));
  for (const p of involved) {
    if (p === childId || forbidden.has(p)) throw new Error('That would make someone their own ancestor.');
  }
  const w = new Writer(c.uid, c.treeId);
  let unionId: string;
  if (target.mode === 'new') {
    unionId = newId(c.uid, c.treeId, 'unions');
    w.union({ id: unionId, partnerIds: [parentId], status: 'married', displayOrder: nextUnionOrder(c.data) });
  } else if (target.mode === 'extend') {
    const u = c.data.unions[target.unionId];
    if (!u || u.partnerIds.length !== 1 || u.partnerIds.includes(parentId)) throw new Error('Cannot add a second parent there.');
    unionId = u.id;
    w.union({ ...u, partnerIds: [...u.partnerIds, parentId] });
  } else {
    unionId = target.unionId;
  }
  const already = Object.values(c.data.links).some((l) => l.unionId === unionId && l.childId === childId);
  if (!already) {
    const lId = newId(c.uid, c.treeId, 'parentChildLinks');
    w.link({ id: lId, unionId, childId, relationType: relation, displayOrder: nextLinkOrder(c.data, unionId) });
  }
  await w.commit();
}

/** People who may NOT be linked as a parent of `childId` (self + descendants). */
export function invalidParentCandidates(data: TreeData, childId: string): Set<string> {
  const s = descendantIds(data, buildIndex(data), childId);
  s.add(childId);
  return s;
}

/* ------------------------------------------------------------------ */
/* Unlink                                                              */
/* ------------------------------------------------------------------ */

/** Removes one parent set from a child. The people involved are kept. */
export async function unlinkParentLink(c: Ctx, linkId: string): Promise<void> {
  const l = c.data.links[linkId];
  if (!l) return;
  const u = c.data.unions[l.unionId];
  const w = new Writer(c.uid, c.treeId);
  w.delLink(linkId);
  if (u && u.partnerIds.length <= 1) {
    const others = Object.values(c.data.links).filter((x) => x.unionId === u.id && x.id !== linkId);
    if (!others.length) w.delUnion(u.id);
  }
  await w.commit();
}

export type SpouseChildChoice = 'keepA' | 'keepB' | 'detach';

/** Breaks a spouse link. If the couple has children, `choice` decides who the children stay attached to. */
export async function unlinkSpouse(c: Ctx, unionId: string, aId: string, bId: string, choice: SpouseChildChoice): Promise<void> {
  const u = c.data.unions[unionId];
  if (!u) return;
  const kids = Object.values(c.data.links).filter((l) => l.unionId === unionId);
  const w = new Writer(c.uid, c.treeId);
  if (!kids.length || choice === 'detach') {
    kids.forEach((l) => w.delLink(l.id));
    w.delUnion(unionId);
  } else {
    w.union({ ...u, partnerIds: [choice === 'keepA' ? aId : bId] });
  }
  await w.commit();
}

/* ------------------------------------------------------------------ */
/* Delete                                                              */
/* ------------------------------------------------------------------ */

/** Deletes a person and cleans up dangling unions / parent-child links. Other people are kept. */
export async function deletePerson(c: Ctx, id: string): Promise<void> {
  const w = new Writer(c.uid, c.treeId);
  w.delPerson(id);
  const goneUnions = new Set<string>();
  const goneLinks = new Set<string>();

  for (const u of Object.values(c.data.unions)) {
    if (!u.partnerIds.includes(id)) continue;
    const remaining = u.partnerIds.filter((p) => p !== id);
    const kids = Object.values(c.data.links).filter((l) => l.unionId === u.id);
    if (!remaining.length || !kids.length) {
      goneUnions.add(u.id);
      w.delUnion(u.id);
      kids.forEach((l) => {
        goneLinks.add(l.id);
        w.delLink(l.id);
      });
    } else {
      w.union({ ...u, partnerIds: remaining }); // children stay with the remaining parent
    }
  }
  for (const l of Object.values(c.data.links)) {
    if (l.childId !== id || goneLinks.has(l.id)) continue;
    goneLinks.add(l.id);
    w.delLink(l.id);
    const u = c.data.unions[l.unionId];
    if (u && !goneUnions.has(u.id) && u.partnerIds.length <= 1) {
      const rest = Object.values(c.data.links).filter((x) => x.unionId === u.id && x.id !== l.id && !goneLinks.has(x.id));
      if (!rest.length) {
        goneUnions.add(u.id);
        w.delUnion(u.id);
      }
    }
  }
  await w.commit();
}

/* ------------------------------------------------------------------ */
/* Edge / layout controls                                              */
/* ------------------------------------------------------------------ */

export async function toggleUnionStatus(c: Ctx, unionId: string): Promise<void> {
  const u = c.data.unions[unionId];
  if (!u) return;
  const w = new Writer(c.uid, c.treeId);
  w.union({ ...u, status: u.status === 'married' ? 'divorced' : 'married' });
  await w.commit();
}

/** Swap the display position of two unions (spouse sides, or bio vs. adoptive parent pair). */
export async function swapUnions(c: Ctx, aId: string, bId: string): Promise<void> {
  const a = c.data.unions[aId];
  const b = c.data.unions[bId];
  if (!a || !b) return;
  const w = new Writer(c.uid, c.treeId);
  let ao = b.displayOrder;
  let bo = a.displayOrder;
  if (ao === bo) bo = ao + 1;
  w.union({ ...a, displayOrder: ao });
  w.union({ ...b, displayOrder: bo });
  await w.commit();
}

/** Move a child one step left (-1) or right (+1) among its siblings in a union. */
export async function moveChild(c: Ctx, unionId: string, childId: string, dir: -1 | 1): Promise<void> {
  const idx = buildIndex(c.data);
  const links = [...(idx.linksOfUnion.get(unionId) ?? [])];
  const i = links.findIndex((l) => l.childId === childId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= links.length) return;
  [links[i], links[j]] = [links[j], links[i]];
  const w = new Writer(c.uid, c.treeId);
  links.forEach((l, n) => {
    if (l.displayOrder !== n) w.link({ ...l, displayOrder: n });
    const p = c.data.persons[l.childId];
    if (p && p.siblingOrder !== n) w.person({ ...p, siblingOrder: n });
  });
  await w.commit();
}

/** Sanity helper for the UI: can `otherId` be linked as a spouse of `personId`? */
export function canLinkSpouse(data: TreeData, personId: string, otherId: string): boolean {
  if (personId === otherId) return false;
  return !Object.values(data.unions).some(
    (u) => u.partnerIds.length === 2 && u.partnerIds.includes(personId) && u.partnerIds.includes(otherId),
  );
}

export { ancestorIds };
