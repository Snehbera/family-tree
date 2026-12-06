import { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';
import { auth, db } from './firebase';
import type { ParentChildLink, Person, TreeData, TreeMeta, Union } from '../types';
import type { SnapshotMeta } from './ops';

export function useAuthUser(): { user: User | null; loading: boolean } {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    return onAuthStateChanged(auth, (u) => {
      setUser(u);
      setLoading(false);
    });
  }, []);
  return { user, loading };
}

export function useTrees(uid: string | undefined) {
  const [trees, setTrees] = useState<TreeMeta[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!uid) return;
    setLoading(true);
    const q = query(collection(db, 'users', uid, 'trees'), orderBy('createdAt', 'asc'));
    return onSnapshot(
      q,
      (snap) => {
        setTrees(snap.docs.map((d) => ({ ...(d.data() as Omit<TreeMeta, 'id'>), id: d.id })));
        setLoading(false);
      },
      () => setLoading(false),
    );
  }, [uid]);
  return { trees, loading };
}

/** Real-time listeners for the three normalised collections of one tree. */
export function useTreeData(uid: string | undefined, treeId: string | undefined) {
  const [persons, setPersons] = useState<Record<string, Person>>({});
  const [unions, setUnions] = useState<Record<string, Union>>({});
  const [links, setLinks] = useState<Record<string, ParentChildLink>>({});
  const [ready, setReady] = useState({ p: false, u: false, l: false });
  const [pending, setPending] = useState({ p: false, u: false, l: false });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPersons({});
    setUnions({});
    setLinks({});
    setReady({ p: false, u: false, l: false });
    setError(null);
    if (!uid || !treeId) return;
    const base = ['users', uid, 'trees', treeId] as const;
    const fail = (e: Error) => setError(e.message);
    const unsubs = [
      onSnapshot(
        collection(db, ...base, 'persons'),
        { includeMetadataChanges: true },
        (snap) => {
          const m: Record<string, Person> = {};
          snap.forEach((d) => (m[d.id] = { ...(d.data() as Person), id: d.id }));
          setPersons(m);
          setReady((r) => ({ ...r, p: true }));
          setPending((r) => ({ ...r, p: snap.metadata.hasPendingWrites }));
        },
        fail,
      ),
      onSnapshot(
        collection(db, ...base, 'unions'),
        { includeMetadataChanges: true },
        (snap) => {
          const m: Record<string, Union> = {};
          snap.forEach((d) => (m[d.id] = { ...(d.data() as Union), id: d.id }));
          setUnions(m);
          setReady((r) => ({ ...r, u: true }));
          setPending((r) => ({ ...r, u: snap.metadata.hasPendingWrites }));
        },
        fail,
      ),
      onSnapshot(
        collection(db, ...base, 'parentChildLinks'),
        { includeMetadataChanges: true },
        (snap) => {
          const m: Record<string, ParentChildLink> = {};
          snap.forEach((d) => (m[d.id] = { ...(d.data() as ParentChildLink), id: d.id }));
          setLinks(m);
          setReady((r) => ({ ...r, l: true }));
          setPending((r) => ({ ...r, l: snap.metadata.hasPendingWrites }));
        },
        fail,
      ),
    ];
    return () => unsubs.forEach((u) => u());
  }, [uid, treeId]);

  const data: TreeData = useMemo(() => ({ persons, unions, links }), [persons, unions, links]);
  return {
    data,
    loading: !(ready.p && ready.u && ready.l),
    syncing: pending.p || pending.u || pending.l,
    error,
  };
}

export function useSnapshots(uid: string | undefined, treeId: string | undefined, enabled: boolean) {
  const [snaps, setSnaps] = useState<SnapshotMeta[]>([]);
  useEffect(() => {
    if (!uid || !treeId || !enabled) return;
    const q = query(collection(db, 'users', uid, 'trees', treeId, 'snapshots'), orderBy('createdAt', 'desc'));
    return onSnapshot(q, (s) =>
      setSnaps(s.docs.map((d) => ({ ...(d.data() as Omit<SnapshotMeta, 'id'>), id: d.id }))),
    );
  }, [uid, treeId, enabled]);
  return snaps;
}

/** useState that persists to localStorage. */
export function useLocalState<T>(key: string, initial: T) {
  const [v, setV] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw) return { ...(typeof initial === 'object' ? (initial as object) : {}), ...JSON.parse(raw) } as T;
    } catch {
      /* ignore */
    }
    return initial;
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(v));
    } catch {
      /* ignore */
    }
  }, [key, v]);
  return [v, setV] as const;
}
