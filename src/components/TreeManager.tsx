import { useState } from 'react';
import type { TreeData, TreeMeta } from '../types';
import {
  createTree,
  deleteSnapshot,
  deleteTree,
  exportTree,
  importTree,
  renameTree,
  restoreSnapshot,
  saveSnapshot,
  type Ctx,
  type SnapshotMeta,
} from '../lib/ops';
import { Modal } from './Modal';
import { Icon } from './Icons';

interface Props {
  uid: string;
  trees: TreeMeta[];
  currentId: string;
  data: TreeData;
  snapshots: SnapshotMeta[];
  onSwitch: (id: string) => void;
  onClose: () => void;
  notify: (msg: string, kind?: 'info' | 'error') => void;
}

function download(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const safeName = (s: string) => s.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'family-tree';

export function TreeManager({ uid, trees, currentId, data, snapshots, onSwitch, onClose, notify }: Props) {
  const [newName, setNewName] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameVal, setRenameVal] = useState('');
  const [armed, setArmed] = useState<string | null>(null); // two-step confirm for destructive buttons
  const [snapLabel, setSnapLabel] = useState('');
  const [busy, setBusy] = useState(false);

  const ctx: Ctx = { uid, treeId: currentId, data };
  const report = (p: Promise<unknown>, ok?: string) =>
    p.then(() => ok && notify(ok)).catch((e: Error) => notify(e.message, 'error'));
  const arm = (key: string, action: () => void) => {
    if (armed === key) {
      setArmed(null);
      action();
    } else {
      setArmed(key);
      window.setTimeout(() => setArmed((a) => (a === key ? null : a)), 4000);
    }
  };

  const create = () => {
    const { id, done } = createTree(uid, newName || 'New family tree');
    report(done);
    setNewName('');
    onSwitch(id);
  };

  const onImport = async (file?: File) => {
    if (!file) return;
    try {
      const raw = JSON.parse(await file.text());
      const { id, done } = importTree(uid, raw);
      report(done, 'Backup imported as a new tree.');
      onSwitch(id);
    } catch (e) {
      notify(e instanceof SyntaxError ? 'That file is not valid JSON.' : (e as Error).message, 'error');
    }
  };

  const doExport = async (t: TreeMeta) => {
    setBusy(true);
    try {
      const b = await exportTree(uid, t.id, t.name);
      download(`${safeName(t.name)}.json`, JSON.stringify(b, null, 2));
    } catch (e) {
      notify((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const doDelete = (t: TreeMeta) => {
    const other = trees.find((x) => x.id !== t.id);
    if (t.id === currentId && other) onSwitch(other.id);
    report(deleteTree(uid, t.id), `Deleted “${t.name}”.`);
  };

  const doRestore = (s: SnapshotMeta) => {
    onClose();
    notify('Restoring snapshot…');
    report(restoreSnapshot(ctx, s), 'Snapshot restored.');
  };

  return (
    <Modal title="Your family trees" wide onClose={onClose}>
      <section className="mb-6">
        <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-stone-500">Trees</div>
        <div className="divide-y divide-stone-200 overflow-hidden rounded-xl border border-stone-200 bg-white">
          {trees.map((t) => (
            <div key={t.id} className={`flex flex-wrap items-center gap-2 px-3 py-2.5 ${t.id === currentId ? 'bg-emerald-50/70' : ''}`}>
              {renaming === t.id ? (
                <form
                  className="flex min-w-0 flex-1 gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    report(renameTree(uid, t.id, renameVal));
                    setRenaming(null);
                  }}
                >
                  <input className="field !py-1" autoFocus value={renameVal} onChange={(e) => setRenameVal(e.target.value)} />
                  <button className="btn btn-primary !py-1" type="submit">Save</button>
                  <button className="btn !py-1" type="button" onClick={() => setRenaming(null)}>Cancel</button>
                </form>
              ) : (
                <>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-stone-800">
                      {t.name}
                      {t.id === currentId && <span className="ml-2 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-white">open</span>}
                    </div>
                    <div className="text-[11px] text-stone-500">Updated {new Date(t.updatedAt).toLocaleString()}</div>
                  </div>
                  {t.id !== currentId && (
                    <button
                      className="btn !py-1"
                      onClick={() => {
                        onSwitch(t.id);
                        onClose();
                      }}
                    >
                      Open
                    </button>
                  )}
                  <button
                    className="btn !py-1"
                    title="Rename"
                    onClick={() => {
                      setRenaming(t.id);
                      setRenameVal(t.name);
                    }}
                  >
                    <Icon name="pencil" size={13} />
                  </button>
                  <button className="btn !py-1" title="Export JSON backup" disabled={busy} onClick={() => doExport(t)}>
                    <Icon name="download" size={13} />
                  </button>
                  <button
                    className={`btn !py-1 ${armed === `del:${t.id}` ? 'btn-danger' : ''}`}
                    title="Delete tree"
                    onClick={() => arm(`del:${t.id}`, () => doDelete(t))}
                  >
                    <Icon name="trash" size={13} />
                    {armed === `del:${t.id}` && 'Confirm?'}
                  </button>
                </>
              )}
            </div>
          ))}
        </div>

        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            create();
          }}
        >
          <input className="field" placeholder="New tree name (e.g. Mother's side)" value={newName} onChange={(e) => setNewName(e.target.value)} />
          <button className="btn btn-primary shrink-0" type="submit">
            <Icon name="plus" size={14} /> Create
          </button>
        </form>
        <label className="btn mt-2 cursor-pointer">
          <Icon name="upload" size={14} /> Import JSON backup
          <input type="file" accept="application/json,.json" className="hidden" onChange={(e) => { onImport(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
      </section>

      <section>
        <div className="mb-2 flex items-center justify-between">
          <div className="text-xs font-semibold uppercase tracking-wide text-stone-500">Snapshots of the open tree</div>
        </div>
        <form
          className="mb-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            report(saveSnapshot(ctx, snapLabel), 'Snapshot saved.');
            setSnapLabel('');
          }}
        >
          <input className="field" placeholder="Label (optional)" value={snapLabel} onChange={(e) => setSnapLabel(e.target.value)} />
          <button className="btn shrink-0" type="submit">
            <Icon name="save" size={14} /> Save snapshot
          </button>
        </form>
        {snapshots.length === 0 ? (
          <p className="text-[13px] text-stone-500">No snapshots yet. Changes sync live; snapshots are manual restore points.</p>
        ) : (
          <div className="divide-y divide-stone-200 overflow-hidden rounded-xl border border-stone-200 bg-white">
            {snapshots.map((s) => (
              <div key={s.id} className="flex items-center gap-2 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-stone-800">{s.label}</div>
                  <div className="text-[11px] text-stone-500">
                    {new Date(s.createdAt).toLocaleString()} · {s.personCount} people
                  </div>
                </div>
                <button
                  className={`btn !py-1 ${armed === `rs:${s.id}` ? 'btn-danger' : ''}`}
                  onClick={() => arm(`rs:${s.id}`, () => doRestore(s))}
                  title="Replace the open tree with this snapshot"
                >
                  {armed === `rs:${s.id}` ? 'Replace tree?' : 'Restore'}
                </button>
                <button className="btn !py-1" title="Delete snapshot" onClick={() => report(deleteSnapshot(uid, currentId, s.id))}>
                  <Icon name="trash" size={13} />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </Modal>
  );
}
