import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { signOut, type User } from 'firebase/auth';
import { auth } from './lib/firebase';
import { useLocalState, useSnapshots, useTreeData, useTrees } from './lib/hooks';
import { computeLayout } from './lib/layout';
import { buildIndex, parentUnionsOf } from './lib/graph';
import {
  addFirstPerson,
  createTree,
  moveChild,
  saveSnapshot,
  swapUnions,
  toggleUnionStatus,
  type Ctx,
} from './lib/ops';
import { defaultSettings, type Gender, type ViewSettings } from './types';
import { Canvas, type CanvasHandle } from './components/Canvas';
import { ContextMenu, type MenuAction } from './components/ContextMenu';
import { DepthSelect, DisplayPanel, ancestorOptions, descendantOptions } from './components/DisplayPanel';
import { TreeManager } from './components/TreeManager';
import {
  AddRelativeModal,
  DeleteModal,
  EditPersonModal,
  LinkExistingModal,
  UnlinkModal,
  type AddMode,
} from './components/PersonModals';
import { GenderPicker } from './components/Modal';
import { Icon } from './components/Icons';

type ModalState =
  | { type: 'edit'; readOnly: boolean }
  | { type: 'add'; mode: AddMode }
  | { type: 'link'; role: 'parent' | 'spouse' }
  | { type: 'unlink'; kind: 'parent' | 'spouse' }
  | { type: 'delete' }
  | { type: 'trees' }
  | null;

export function Workspace({ user }: { user: User }) {
  const uid = user.uid;
  const { trees, loading: treesLoading } = useTrees(uid);

  const [storedTree, setStoredTree] = useLocalState<{ id: string }>(`ft:${uid}:tree`, { id: '' });
  const [settings, setSettings] = useLocalState<ViewSettings>(`ft:${uid}:settings`, defaultSettings);
  const [focusByTree, setFocusByTree] = useState<Record<string, string>>({});
  const [editMode, setEditMode] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [modal, setModal] = useState<ModalState>(null);
  const [showDisplay, setShowDisplay] = useState(false);
  const [toast, setToast] = useState<{ msg: string; kind: 'info' | 'error' } | null>(null);
  const canvasRef = useRef<CanvasHandle>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const autoCreated = useRef(false);

  const notify = useCallback((msg: string, kind: 'info' | 'error' = 'info') => {
    setToast({ msg, kind });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), kind === 'error' ? 6000 : 2600);
  }, []);

  /** Fire-and-forget Firestore write: UI updates instantly from the local cache; errors surface as a toast. */
  const fire = useCallback(
    (p: Promise<unknown>) => {
      p.catch((e: Error) => notify(e.message || 'Could not save that change.', 'error'));
    },
    [notify],
  );

  // pick the open tree
  const currentId = trees.some((t) => t.id === storedTree.id) ? storedTree.id : (trees[0]?.id ?? '');
  const currentTree = trees.find((t) => t.id === currentId);
  const switchTree = useCallback(
    (id: string) => {
      setStoredTree({ id });
      setMenuOpen(false);
    },
    [setStoredTree],
  );

  // first run: create a starter tree
  useEffect(() => {
    if (!treesLoading && trees.length === 0 && !autoCreated.current) {
      autoCreated.current = true;
      const { id, done } = createTree(uid, 'My family tree');
      done.catch((e: Error) => notify(e.message, 'error'));
      setStoredTree({ id });
    }
  }, [treesLoading, trees.length, uid, setStoredTree, notify]);

  const { data, loading: dataLoading, syncing, error } = useTreeData(uid, currentId || undefined);
  const ctx: Ctx = useMemo(() => ({ uid, treeId: currentId, data }), [uid, currentId, data]);
  const snapshots = useSnapshots(uid, currentId || undefined, modal?.type === 'trees');

  // focus person
  const personIds = Object.keys(data.persons);
  const storedFocus = focusByTree[currentId];
  const focusId = storedFocus && data.persons[storedFocus] ? storedFocus : defaultFocus(data);
  const focusPerson = data.persons[focusId];
  const setFocus = (id: string) => setFocusByTree((m) => ({ ...m, [currentId]: id }));

  const layout = useMemo(
    () => (focusPerson ? computeLayout(data, focusId, settings) : null),
    [data, focusId, focusPerson, settings],
  );

  // leaving edit mode closes edit-only UI
  useEffect(() => {
    if (!editMode && modal && modal.type !== 'trees' && !(modal.type === 'edit' && modal.readOnly)) setModal(null);
  }, [editMode]); // eslint-disable-line react-hooks/exhaustive-deps

  const select = (id: string) => {
    if (id === focusId) setMenuOpen((o) => !o);
    else {
      setFocus(id);
      setMenuOpen(true);
    }
  };

  const onAction = (a: MenuAction) => {
    switch (a) {
      case 'edit':
        return setModal({ type: 'edit', readOnly: false });
      case 'view':
        return setModal({ type: 'edit', readOnly: true });
      case 'center':
        setMenuOpen(false);
        return canvasRef.current?.centerOn(focusId);
      case 'unlock':
        setEditMode(true);
        return;
      case 'addParents':
        return setModal({ type: 'add', mode: 'parents' });
      case 'addSpouse':
        return setModal({ type: 'add', mode: 'spouse' });
      case 'addChild':
        return setModal({ type: 'add', mode: 'child' });
      case 'addSibling':
        return setModal({ type: 'add', mode: 'sibling' });
      case 'linkParent':
        return setModal({ type: 'link', role: 'parent' });
      case 'linkSpouse':
        return setModal({ type: 'link', role: 'spouse' });
      case 'unlinkParent':
        return setModal({ type: 'unlink', kind: 'parent' });
      case 'unlinkSpouse':
        return setModal({ type: 'unlink', kind: 'spouse' });
      case 'delete':
        return setModal({ type: 'delete' });
      case 'moveLeft':
      case 'moveRight': {
        const u = parentUnionsOf(data, buildIndex(data), focusId)[0];
        if (u) fire(moveChild(ctx, u.id, focusId, a === 'moveLeft' ? -1 : 1));
        return;
      }
    }
  };

  const exportImage = async () => {
    try {
      notify('Rendering image…');
      const name = (currentTree?.name ?? 'family-tree').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-');
      await canvasRef.current?.exportPng(`${name || 'family-tree'}.png`);
    } catch (e) {
      notify((e as Error).message || 'Could not render the image.', 'error');
    }
  };

  const quickSnapshot = () => {
    saveSnapshot(ctx, '')
      .then(() => notify('Snapshot saved.'))
      .catch((e: Error) => notify(e.message, 'error'));
  };

  const closeModal = () => setModal(null);

  return (
    <div className="flex h-full flex-col">
      {/* ---------------- top bar ---------------- */}
      <header className="relative z-40 flex flex-wrap items-center gap-2 border-b border-stone-200 bg-white/90 px-3 py-2 backdrop-blur">
        <div className="flex items-center gap-2 pr-1">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-700 text-white">
            <Icon name="tree" size={18} />
          </span>
          <button
            className="flex items-center gap-1 rounded-lg px-2 py-1 font-display text-base font-bold text-stone-900 hover:bg-stone-100"
            onClick={() => setModal({ type: 'trees' })}
            title="Manage trees"
          >
            <span className="max-w-[40vw] truncate">{currentTree?.name ?? 'Family Tree'}</span>
            <Icon name="chevD" size={14} />
          </button>
          {trees.length > 1 && (
            <select
              className="hidden max-w-[10rem] rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs sm:block"
              value={currentId}
              onChange={(e) => switchTree(e.target.value)}
              aria-label="Switch tree"
            >
              {trees.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          )}
        </div>

        <PersonSearch data={data} onPick={(id) => { setFocus(id); setMenuOpen(false); }} />

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <span
            className={`hidden items-center gap-1 text-[11px] sm:flex ${syncing ? 'text-amber-600' : 'text-emerald-700'}`}
            title={syncing ? 'Waiting to sync with Firestore' : 'All changes synced'}
          >
            <Icon name="cloud" size={14} />
            {syncing ? 'Syncing…' : 'Synced'}
          </span>

          <button
            className={`btn ${editMode ? 'border-amber-500 bg-amber-50 text-amber-800' : ''}`}
            onClick={() => {
              setEditMode((v) => !v);
              if (editMode) setMenuOpen(false);
            }}
            aria-pressed={editMode}
            title={editMode ? 'Switch to read-only view' : 'Unlock editing'}
          >
            <Icon name={editMode ? 'unlock' : 'lock'} size={15} />
            {editMode ? 'Editing' : 'View only'}
          </button>

          <button className="btn" onClick={quickSnapshot} disabled={!personIds.length} title="Save a restore point">
            <Icon name="save" size={15} /> <span className="hidden md:inline">Save snapshot</span>
          </button>
          <button className="btn" onClick={exportImage} disabled={!layout} title="Download the visible tree as a PNG">
            <Icon name="image" size={15} /> <span className="hidden md:inline">Export PNG</span>
          </button>

          <div className="relative">
            <button className={`btn ${showDisplay ? 'bg-stone-100' : ''}`} onClick={() => setShowDisplay((v) => !v)} title="Display settings">
              <Icon name="sliders" size={15} /> <span className="hidden md:inline">Display</span>
            </button>
            {showDisplay && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setShowDisplay(false)} />
                <DisplayPanel settings={settings} onChange={setSettings} />
              </>
            )}
          </div>

          <button className="btn" onClick={() => signOut(auth)} title={`Sign out (${user.email ?? ''})`}>
            <Icon name="logout" size={15} />
          </button>
        </div>
      </header>

      {/* ---------------- canvas ---------------- */}
      <main className="relative min-h-0 flex-1">
        {error ? (
          <Centered>
            <p className="max-w-md text-center text-sm text-red-700">
              Could not load this tree: {error}. Check that your Firestore rules are published and that you are signed in.
            </p>
          </Centered>
        ) : treesLoading || (currentId && dataLoading) ? (
          <Centered>
            <p className="text-sm text-stone-500">Loading…</p>
          </Centered>
        ) : !currentId ? (
          <Centered>
            <p className="text-sm text-stone-500">Setting up your first tree…</p>
          </Centered>
        ) : !layout || !focusPerson ? (
          <EmptyTree
            onCreate={(name, gender) => {
              fire(addFirstPerson(ctx, name, gender).then((id) => setFocus(id)));
              setEditMode(true);
            }}
          />
        ) : (
          <>
            <Canvas
              ref={canvasRef}
              layout={layout}
              data={data}
              settings={settings}
              focusId={focusId}
              resetKey={currentId}
              menuOpen={menuOpen}
              editMode={editMode}
              onSelect={select}
              onBackgroundClick={() => setMenuOpen(false)}
              onToggleUnion={(id) => fire(toggleUnionStatus(ctx, id))}
              onSwapUnions={(a, b) => fire(swapUnions(ctx, a, b))}
              overlay={({ rect, vw, vh }) =>
                menuOpen && rect ? (
                  <ContextMenu
                    person={focusPerson}
                    data={data}
                    editMode={editMode}
                    rect={rect}
                    vw={vw}
                    vh={vh}
                    onAction={onAction}
                    onClose={() => setMenuOpen(false)}
                  />
                ) : null
              }
            />
            <DepthSelect
              label="Ancestors"
              position="left-4 top-4"
              value={settings.ancestorDepth}
              options={ancestorOptions}
              onChange={(v) => setSettings({ ...settings, ancestorDepth: v })}
            />
            <DepthSelect
              label="Descendants"
              position="bottom-4 left-4"
              value={settings.descendantMode}
              options={descendantOptions}
              onChange={(v) => setSettings({ ...settings, descendantMode: v })}
            />
            <Legend />
          </>
        )}

        {toast && (
          <div
            className={`pointer-events-none absolute bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full px-4 py-2 text-sm shadow-lg ${
              toast.kind === 'error' ? 'bg-red-600 text-white' : 'bg-stone-800 text-white'
            }`}
            role="status"
          >
            {toast.msg}
          </div>
        )}
      </main>

      {/* ---------------- modals ---------------- */}
      {modal?.type === 'edit' && focusPerson && (
        <EditPersonModal key={focusId} person={focusPerson} readOnly={modal.readOnly || !editMode} ctx={ctx} fire={fire} onClose={closeModal} />
      )}
      {modal?.type === 'add' && focusPerson && (
        <AddRelativeModal mode={modal.mode} person={focusPerson} data={data} ctx={ctx} fire={fire} onClose={closeModal} />
      )}
      {modal?.type === 'link' && focusPerson && (
        <LinkExistingModal role={modal.role} person={focusPerson} data={data} ctx={ctx} fire={fire} onClose={closeModal} />
      )}
      {modal?.type === 'unlink' && focusPerson && (
        <UnlinkModal kind={modal.kind} person={focusPerson} data={data} ctx={ctx} fire={fire} onClose={closeModal} />
      )}
      {modal?.type === 'delete' && focusPerson && (
        <DeleteModal
          person={focusPerson}
          data={data}
          ctx={ctx}
          fire={fire}
          onClose={closeModal}
          onDeleted={() => setMenuOpen(false)}
        />
      )}
      {modal?.type === 'trees' && currentId && (
        <TreeManager
          uid={uid}
          trees={trees}
          currentId={currentId}
          data={data}
          snapshots={snapshots}
          onSwitch={switchTree}
          onClose={closeModal}
          notify={notify}
        />
      )}
    </div>
  );
}

/** Oldest root person (someone without parents) – a sensible default focus. */
function defaultFocus(data: ReturnType<typeof useTreeData>['data']): string {
  const ids = Object.keys(data.persons);
  if (!ids.length) return '';
  const idx = buildIndex(data);
  const roots = ids.filter((id) => !(idx.parentLinksOfChild.get(id) ?? []).length);
  const pool = (roots.length ? roots : ids).map((id) => data.persons[id]);
  pool.sort((a, b) => a.siblingOrder - b.siblingOrder || a.id.localeCompare(b.id));
  return pool[0].id;
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex h-full items-center justify-center p-6">{children}</div>;
}

function EmptyTree({ onCreate }: { onCreate: (name: string, g: Gender) => void }) {
  const [name, setName] = useState('');
  const [g, setG] = useState<Gender>('male');
  return (
    <Centered>
      <form
        className="w-full max-w-sm rounded-3xl border border-stone-200 bg-white p-6 shadow-xl"
        onSubmit={(e) => {
          e.preventDefault();
          onCreate(name.trim() || 'Me', g);
        }}
      >
        <h2 className="font-display text-xl font-bold text-stone-900">Start your tree</h2>
        <p className="mb-4 mt-1 text-sm text-stone-500">Add the first person – usually yourself. You can add parents, spouses and children from there.</p>
        <label className="label">Name</label>
        <input className="field mb-3" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" />
        <label className="label">Gender</label>
        <div className="mb-4">
          <GenderPicker value={g} onChange={setG} />
        </div>
        <button className="btn btn-primary w-full !py-2.5" type="submit">
          <Icon name="userPlus" size={15} /> Add first person
        </button>
      </form>
    </Centered>
  );
}

function PersonSearch({ data, onPick }: { data: ReturnType<typeof useTreeData>['data']; onPick: (id: string) => void }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const results = useMemo(
    () => (q.trim() ? Object.values(data.persons).filter((p) => p.fullName.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8) : []),
    [q, data.persons],
  );
  return (
    <div className="relative min-w-[9rem] flex-1 sm:max-w-xs">
      <Icon name="search" size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400" />
      <input
        className="field !py-1.5 !pl-8"
        placeholder="Find a person…"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
      />
      {open && results.length > 0 && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1 overflow-hidden rounded-xl border border-stone-200 bg-white shadow-lg">
          {results.map((p) => (
            <button
              key={p.id}
              className="block w-full px-3 py-2 text-left text-sm hover:bg-stone-100"
              onMouseDown={(e) => {
                e.preventDefault();
                onPick(p.id);
                setQ('');
                setOpen(false);
              }}
            >
              {p.fullName}
              <span className="ml-2 text-xs text-stone-400">{p.birthDate}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Legend() {
  return (
    <div className="pointer-events-none absolute bottom-4 left-1/2 z-10 hidden -translate-x-1/2 items-center gap-4 rounded-full border border-stone-200 bg-white/85 px-4 py-1.5 text-[11px] text-stone-500 backdrop-blur lg:flex">
      <span className="flex items-center gap-1.5"><span className="h-0.5 w-5 bg-rose-600" /> Married</span>
      <span className="flex items-center gap-1.5"><span className="h-0 w-5 border-t-2 border-dashed border-stone-400" /> Divorced</span>
      <span className="flex items-center gap-1.5"><span className="h-0.5 w-5 bg-stone-500" /> Biological</span>
      <span className="flex items-center gap-1.5"><span className="h-0 w-5 border-t-2 border-dotted border-amber-600" /> Adoptive</span>
    </div>
  );
}
