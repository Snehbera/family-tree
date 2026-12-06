import { useMemo, useState } from 'react';
import type { Gender, Person, RelationType, TreeData } from '../types';
import {
  addChild,
  addParents,
  addSpouse,
  canLinkSpouse,
  deletePerson,
  invalidParentCandidates,
  linkParent,
  linkSpouse,
  savePerson,
  unlinkParentLink,
  unlinkSpouse,
  type Ctx,
  type ParentTarget,
  type SpouseChildChoice,
} from '../lib/ops';
import { buildIndex, otherPartner, parentUnionsOf, personName, searchPersons, unionLabel } from '../lib/graph';
import { isValidDateInput } from '../lib/dates';
import { Field, GenderPicker, Modal } from './Modal';
import { Icon } from './Icons';

/** Runs a Firestore write without blocking the UI (local listeners update instantly, even offline). */
type Fire = (p: Promise<unknown>) => void;

/* ------------------------------------------------------------------ */
/* Edit / view details                                                 */
/* ------------------------------------------------------------------ */

function resizeImage(file: File, max = 220): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s);
      c.height = Math.round(img.height * s);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read that image.'));
    };
    img.src = url;
  });
}

export function EditPersonModal({
  person,
  readOnly,
  ctx,
  fire,
  onClose,
}: {
  person: Person;
  readOnly: boolean;
  ctx: Ctx;
  fire: Fire;
  onClose: () => void;
}) {
  const [f, setF] = useState({ ...person });
  const [err, setErr] = useState('');
  const set = <K extends keyof Person>(k: K, v: Person[K]) => setF((p) => ({ ...p, [k]: v }));

  const save = () => {
    if (!isValidDateInput(f.birthDate)) return setErr('Birth date must look like 1950, 1950-03 or 1950-03-27.');
    if (!f.isLiving && !isValidDateInput(f.deathDate)) return setErr('Death date must look like 2010, 2010-06 or 2010-06-15.');
    fire(savePerson(ctx, person.id, f));
    onClose();
  };

  const onFile = async (file?: File) => {
    if (!file) return;
    try {
      set('photoUrl', await resizeImage(file));
      setErr('');
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  return (
    <Modal
      title={readOnly ? 'Person details' : 'Edit details'}
      onClose={onClose}
      footer={
        readOnly ? (
          <button className="btn" onClick={onClose}>Close</button>
        ) : (
          <>
            <button className="btn" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary" onClick={save}>Save</button>
          </>
        )
      }
    >
      <div className="mb-4 flex items-center gap-4">
        <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full border border-stone-300 bg-white text-stone-400">
          {f.photoUrl ? <img src={f.photoUrl} alt="" className="h-full w-full object-cover" /> : <Icon name="user" size={34} />}
        </div>
        {!readOnly && (
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex gap-2">
              <label className="btn cursor-pointer">
                <Icon name="camera" size={14} /> Upload
                <input type="file" accept="image/*" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
              </label>
              {f.photoUrl && (
                <button className="btn" onClick={() => set('photoUrl', '')}>Remove</button>
              )}
            </div>
            <input
              className="field"
              placeholder="…or paste an image URL"
              value={f.photoUrl.startsWith('data:') ? '' : f.photoUrl}
              onChange={(e) => set('photoUrl', e.target.value)}
            />
          </div>
        )}
      </div>

      <Field label="Full name">
        <input className="field" value={f.fullName} disabled={readOnly} autoFocus={!readOnly} onChange={(e) => set('fullName', e.target.value)} />
      </Field>
      <Field label="Gender">
        <GenderPicker value={f.gender} onChange={(g) => set('gender', g)} disabled={readOnly} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Birth date">
          <input className="field" placeholder="YYYY-MM-DD" value={f.birthDate} disabled={readOnly} onChange={(e) => set('birthDate', e.target.value)} />
        </Field>
        <Field label="Death date">
          <input
            className="field disabled:bg-stone-100"
            placeholder="YYYY-MM-DD"
            value={f.isLiving ? '' : f.deathDate}
            disabled={readOnly || f.isLiving}
            onChange={(e) => set('deathDate', e.target.value)}
          />
        </Field>
      </div>
      <label className="mb-3 flex items-center gap-2 text-sm text-stone-700">
        <input type="checkbox" checked={f.isLiving} disabled={readOnly} onChange={(e) => set('isLiving', e.target.checked)} />
        Living
      </label>
      <p className="-mt-1 mb-3 text-[11px] text-stone-500">Partial dates are fine: 1950 or 1950-03.</p>
      <Field label="Notes">
        <textarea className="field min-h-[84px]" value={f.customNotes} disabled={readOnly} onChange={(e) => set('customNotes', e.target.value)} />
      </Field>
      {err && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Add relative                                                        */
/* ------------------------------------------------------------------ */

export type AddMode = 'parents' | 'spouse' | 'child' | 'sibling';

export function AddRelativeModal({
  mode,
  person,
  data,
  ctx,
  fire,
  onClose,
}: {
  mode: AddMode;
  person: Person;
  data: TreeData;
  ctx: Ctx;
  fire: Fire;
  onClose: () => void;
}) {
  const idx = useMemo(() => buildIndex(data), [data]);
  const parentUnions = useMemo(() => parentUnionsOf(data, idx, person.id), [data, idx, person.id]);
  const myUnions = idx.unionsOfPerson.get(person.id) ?? [];

  const unionOptions = useMemo(() => {
    if (mode === 'child') {
      const opts = myUnions.map((u) => ({
        value: u.id,
        label: u.partnerIds.length === 2 ? `With ${unionLabel(data, u, person.id)}` : 'Single parent (no partner)',
      }));
      const hasSolo = myUnions.some((u) => u.partnerIds.length === 1);
      if (!hasSolo) opts.push({ value: `solo:${person.id}`, label: 'Single parent (no partner)' });
      return opts;
    }
    if (mode === 'sibling') {
      return parentUnions.map((u) => ({ value: u.id, label: `Child of ${unionLabel(data, u)}` }));
    }
    return [];
  }, [mode, myUnions, parentUnions, data, person.id]);

  const defaultGender: Gender = mode === 'spouse' ? (person.gender === 'male' ? 'female' : person.gender === 'female' ? 'male' : 'other') : 'other';
  const [name, setName] = useState('');
  const [father, setFather] = useState('');
  const [mother, setMother] = useState('');
  const [gender, setGender] = useState<Gender>(defaultGender);
  const [unionId, setUnionId] = useState(unionOptions[0]?.value ?? '');
  const [relation, setRelation] = useState<RelationType>('biological');

  const title = {
    parents: parentUnions.length ? 'Add adoptive / foster parents' : 'Add parents',
    spouse: 'Add spouse',
    child: 'Add child',
    sibling: 'Add sibling',
  }[mode];

  const submit = () => {
    if (mode === 'parents') fire(addParents(ctx, person.id, father.trim(), mother.trim()));
    else if (mode === 'spouse') fire(addSpouse(ctx, person.id, name.trim(), gender));
    else if (unionId) fire(addChild(ctx, unionId, name.trim(), gender, relation));
    onClose();
  };

  return (
    <Modal
      title={`${title} – ${person.fullName}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={submit} disabled={(mode === 'child' || mode === 'sibling') && !unionId}>
            Add
          </button>
        </>
      }
    >
      {mode === 'parents' ? (
        <>
          {parentUnions.length > 0 && (
            <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-800">
              {person.fullName} already has parents, so this second set will be marked <b>adoptive / foster</b>.
            </p>
          )}
          <Field label="Father's name">
            <input className="field" autoFocus placeholder="Unknown father" value={father} onChange={(e) => setFather(e.target.value)} />
          </Field>
          <Field label="Mother's name">
            <input className="field" placeholder="Unknown mother" value={mother} onChange={(e) => setMother(e.target.value)} />
          </Field>
        </>
      ) : (
        <>
          {(mode === 'child' || mode === 'sibling') && unionOptions.length > 1 && (
            <Field label={mode === 'child' ? 'Which partner is the other parent?' : 'Which parent set?'}>
              <select className="field" value={unionId} onChange={(e) => setUnionId(e.target.value)}>
                {unionOptions.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </Field>
          )}
          {(mode === 'child' || mode === 'sibling') && unionOptions.length === 1 && (
            <p className="mb-3 text-[13px] text-stone-600">{unionOptions[0].label}</p>
          )}
          <Field label="Name">
            <input className="field" autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} />
          </Field>
          <Field label="Gender">
            <GenderPicker value={gender} onChange={setGender} />
          </Field>
          {(mode === 'child' || mode === 'sibling') && (
            <Field label="Relationship">
              <select className="field" value={relation} onChange={(e) => setRelation(e.target.value as RelationType)}>
                <option value="biological">Biological</option>
                <option value="adoptive">Adoptive / foster</option>
              </select>
            </Field>
          )}
        </>
      )}
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Link existing person                                                */
/* ------------------------------------------------------------------ */

export function LinkExistingModal({
  role,
  person,
  data,
  ctx,
  fire,
  onClose,
}: {
  role: 'parent' | 'spouse';
  person: Person;
  data: TreeData;
  ctx: Ctx;
  fire: Fire;
  onClose: () => void;
}) {
  const idx = useMemo(() => buildIndex(data), [data]);
  const [q, setQ] = useState('');
  const [otherId, setOtherId] = useState<string | null>(null);
  const [targetKey, setTargetKey] = useState('');
  const [relation, setRelation] = useState<RelationType | ''>('');

  const parentUnions = useMemo(() => parentUnionsOf(data, idx, person.id), [data, idx, person.id]);
  const currentParents = useMemo(() => new Set(parentUnions.flatMap((u) => u.partnerIds)), [parentUnions]);
  const invalid = useMemo(() => invalidParentCandidates(data, person.id), [data, person.id]);

  const candidates = useMemo(
    () =>
      searchPersons(data, q, 50).filter((p) =>
        role === 'spouse' ? canLinkSpouse(data, person.id, p.id) : !invalid.has(p.id) && !currentParents.has(p.id),
      ),
    [data, q, role, person.id, invalid, currentParents],
  );

  const targets = useMemo(() => {
    if (role !== 'parent' || !otherId) return [] as { key: string; label: string; target: ParentTarget }[];
    const out: { key: string; label: string; target: ParentTarget }[] = [];
    const other = personName(data.persons[otherId]);
    for (const u of parentUnions) {
      if (u.partnerIds.length === 1 && !u.partnerIds.includes(otherId)) {
        out.push({
          key: `extend:${u.id}`,
          label: `Second parent alongside ${personName(data.persons[u.partnerIds[0]])}`,
          target: { mode: 'extend', unionId: u.id },
        });
      }
    }
    for (const u of idx.unionsOfPerson.get(otherId) ?? []) {
      if (parentUnions.some((pu) => pu.id === u.id)) continue;
      if (u.partnerIds.some((p) => invalid.has(p))) continue;
      out.push({
        key: `existing:${u.id}`,
        label: u.partnerIds.length === 2 ? `Use existing couple ${unionLabel(data, u)}` : `Use ${other}'s single-parent family`,
        target: { mode: 'existing', unionId: u.id },
      });
    }
    out.push({ key: 'new', label: `${other} alone, as a new parent set`, target: { mode: 'new' } });
    return out;
  }, [role, otherId, parentUnions, idx, data, invalid]);

  const chosenKey = targets.some((t) => t.key === targetKey) ? targetKey : (targets[0]?.key ?? '');
  const effRelation: RelationType = relation || (parentUnions.length ? 'adoptive' : 'biological');

  const submit = () => {
    if (!otherId) return;
    if (role === 'spouse') fire(linkSpouse(ctx, person.id, otherId));
    else {
      const t = targets.find((x) => x.key === chosenKey);
      if (!t) return;
      fire(linkParent(ctx, person.id, otherId, t.target, effRelation));
    }
    onClose();
  };

  return (
    <Modal
      title={`Link existing ${role} – ${person.fullName}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={!otherId} onClick={submit}>
            Link
          </button>
        </>
      }
    >
      <Field label="Search people">
        <input className="field" autoFocus placeholder="Type a name…" value={q} onChange={(e) => setQ(e.target.value)} />
      </Field>
      <div className="mb-3 max-h-48 overflow-y-auto rounded-lg border border-stone-200 bg-white">
        {candidates.length === 0 && <div className="p-3 text-sm text-stone-500">No eligible people found.</div>}
        {candidates.map((p) => (
          <button
            key={p.id}
            onClick={() => setOtherId(p.id)}
            className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-stone-50 ${otherId === p.id ? 'bg-emerald-50 font-semibold text-emerald-800' : ''}`}
          >
            <span>{p.fullName}</span>
            <span className="text-xs text-stone-400">{p.birthDate || ''}</span>
          </button>
        ))}
      </div>

      {role === 'parent' && otherId && (
        <>
          <Field label="How should they be connected?">
            <div className="space-y-1.5">
              {targets.map((t) => (
                <label key={t.key} className="flex cursor-pointer items-start gap-2 rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm">
                  <input type="radio" className="mt-0.5" checked={chosenKey === t.key} onChange={() => setTargetKey(t.key)} />
                  <span>{t.label}</span>
                </label>
              ))}
            </div>
          </Field>
          <Field label="Relationship">
            <select className="field" value={effRelation} onChange={(e) => setRelation(e.target.value as RelationType)}>
              <option value="biological">Biological</option>
              <option value="adoptive">Adoptive / foster</option>
            </select>
          </Field>
        </>
      )}
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Unlink                                                              */
/* ------------------------------------------------------------------ */

export function UnlinkModal({
  kind,
  person,
  data,
  ctx,
  fire,
  onClose,
}: {
  kind: 'parent' | 'spouse';
  person: Person;
  data: TreeData;
  ctx: Ctx;
  fire: Fire;
  onClose: () => void;
}) {
  const idx = useMemo(() => buildIndex(data), [data]);
  const parentLinks = (idx.parentLinksOfChild.get(person.id) ?? []).filter((l) => data.unions[l.unionId]);
  const spouseUnions = (idx.unionsOfPerson.get(person.id) ?? []).filter((u) => u.partnerIds.length === 2);
  const [sel, setSel] = useState(spouseUnions[0]?.id ?? '');
  const [choice, setChoice] = useState<SpouseChildChoice>('keepA');

  const union = data.unions[sel];
  const spouseId = union ? otherPartner(union, person.id) : undefined;
  const kids = union ? (idx.linksOfUnion.get(union.id) ?? []).length : 0;

  return (
    <Modal
      title={kind === 'parent' ? `Unlink parents – ${person.fullName}` : `Unlink spouse – ${person.fullName}`}
      onClose={onClose}
      footer={
        kind === 'spouse' ? (
          <>
            <button className="btn" onClick={onClose}>Cancel</button>
            <button
              className="btn btn-danger"
              disabled={!union || !spouseId}
              onClick={() => {
                if (!union || !spouseId) return;
                fire(unlinkSpouse(ctx, union.id, person.id, spouseId, choice));
                onClose();
              }}
            >
              Unlink spouse
            </button>
          </>
        ) : (
          <button className="btn" onClick={onClose}>Cancel</button>
        )
      }
    >
      <p className="mb-3 text-[13px] text-stone-600">
        Only the relationship is removed – nobody is deleted.
      </p>
      {kind === 'parent' ? (
        <div className="space-y-2">
          {parentLinks.map((l) => (
            <div key={l.id} className="flex items-center justify-between rounded-lg border border-stone-200 bg-white px-3 py-2">
              <div className="text-sm">
                {unionLabel(data, data.unions[l.unionId])}
                <span className="ml-2 rounded bg-stone-100 px-1.5 py-0.5 text-[10px] uppercase text-stone-500">{l.relationType}</span>
              </div>
              <button
                className="btn btn-danger !py-1"
                onClick={() => {
                  fire(unlinkParentLink(ctx, l.id));
                  onClose();
                }}
              >
                Unlink
              </button>
            </div>
          ))}
        </div>
      ) : (
        <>
          <Field label="Which spouse?">
            <select className="field" value={sel} onChange={(e) => setSel(e.target.value)}>
              {spouseUnions.map((u) => (
                <option key={u.id} value={u.id}>
                  {unionLabel(data, u, person.id)} ({u.status})
                </option>
              ))}
            </select>
          </Field>
          {union && spouseId && kids > 0 && (
            <Field label={`They have ${kids} ${kids === 1 ? 'child' : 'children'} together. Keep them attached to:`}>
              <div className="space-y-1.5">
                {(
                  [
                    ['keepA', person.fullName],
                    ['keepB', personName(data.persons[spouseId])],
                    ['detach', 'Neither (remove the parent link)'],
                  ] as [SpouseChildChoice, string][]
                ).map(([v, label]) => (
                  <label key={v} className="flex cursor-pointer items-center gap-2 rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm">
                    <input type="radio" checked={choice === v} onChange={() => setChoice(v)} />
                    {label}
                  </label>
                ))}
              </div>
            </Field>
          )}
        </>
      )}
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Delete                                                              */
/* ------------------------------------------------------------------ */

export function DeleteModal({
  person,
  data,
  ctx,
  fire,
  onClose,
  onDeleted,
}: {
  person: Person;
  data: TreeData;
  ctx: Ctx;
  fire: Fire;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const idx = useMemo(() => buildIndex(data), [data]);
  const unions = idx.unionsOfPerson.get(person.id) ?? [];
  const kids = unions.reduce((n, u) => n + (idx.linksOfUnion.get(u.id) ?? []).length, 0);
  const spouses = unions.filter((u) => u.partnerIds.length === 2).length;
  const parents = parentUnionsOf(data, idx, person.id).length;
  return (
    <Modal
      title="Delete person"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button
            className="btn btn-danger"
            onClick={() => {
              fire(deletePerson(ctx, person.id));
              onDeleted();
              onClose();
            }}
          >
            <Icon name="trash" size={14} /> Delete
          </button>
        </>
      }
    >
      <p className="text-sm text-stone-700">
        Delete <b>{person.fullName}</b>? This cannot be undone.
      </p>
      <ul className="mt-3 list-disc space-y-1 pl-5 text-[13px] text-stone-600">
        <li>Only this person is removed; relatives stay in the tree.</li>
        {spouses > 0 && <li>{spouses} spouse link{spouses > 1 ? 's' : ''} will be removed.</li>}
        {kids > 0 && <li>{kids} child link{kids > 1 ? 's' : ''} will remain with the other parent, or be removed if there is none.</li>}
        {parents > 0 && <li>Links to {parents} parent set{parents > 1 ? 's' : ''} will be removed.</li>}
      </ul>
    </Modal>
  );
}
