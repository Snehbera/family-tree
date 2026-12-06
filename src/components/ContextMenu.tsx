import type { ReactNode } from 'react';
import type { Person, TreeData } from '../types';
import { buildIndex, parentUnionsOf } from '../lib/graph';
import { Icon, type IconName } from './Icons';
import type { ScreenRect } from './Canvas';

export type MenuAction =
  | 'edit'
  | 'view'
  | 'addParents'
  | 'addSpouse'
  | 'addChild'
  | 'addSibling'
  | 'linkParent'
  | 'linkSpouse'
  | 'unlinkParent'
  | 'unlinkSpouse'
  | 'moveLeft'
  | 'moveRight'
  | 'delete'
  | 'center'
  | 'unlock';

interface Props {
  person: Person;
  data: TreeData;
  editMode: boolean;
  rect: ScreenRect;
  vw: number;
  vh: number;
  onAction: (a: MenuAction) => void;
  onClose: () => void;
}

function Item({
  icon,
  children,
  onClick,
  disabled,
  danger,
  hint,
}: {
  icon: IconName;
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  hint?: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      title={disabled ? hint : undefined}
      onClick={onClick}
      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] transition ${
        danger ? 'text-red-600 hover:bg-red-50' : 'text-stone-700 hover:bg-stone-100'
      } disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent`}
    >
      <Icon name={icon} size={15} />
      <span className="flex-1">{children}</span>
    </button>
  );
}

const Section = ({ children }: { children: ReactNode }) => (
  <div className="px-2.5 pb-0.5 pt-2 text-[10px] font-semibold uppercase tracking-wider text-stone-400">{children}</div>
);

export function ContextMenu({ person, data, editMode, rect, vw, vh, onAction, onClose }: Props) {
  const idx = buildIndex(data);
  const parentUnions = parentUnionsOf(data, idx, person.id);
  const hasParents = parentUnions.length > 0;
  const myUnions = idx.unionsOfPerson.get(person.id) ?? [];
  const hasSpouse = myUnions.some((u) => u.partnerIds.length === 2);
  const firstParentUnion = parentUnions[0];
  const sibCount = firstParentUnion ? (idx.linksOfUnion.get(firstParentUnion.id) ?? []).length : 0;

  const W = 236;
  const GAP = 14;
  let left = rect.left + rect.width + GAP;
  if (left + W > vw - 8) left = Math.max(8, rect.left - W - GAP);
  const maxH = Math.max(240, vh - 24);
  let top = rect.top + rect.height / 2 - 40;
  top = Math.min(Math.max(12, top), Math.max(12, vh - maxH - 12 + 0));

  return (
    <div
      className="absolute z-30 flex flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white/95 shadow-xl backdrop-blur"
      style={{ left, top, width: W, maxHeight: maxH }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-start justify-between gap-2 border-b border-stone-100 px-3 py-2.5">
        <div className="min-w-0">
          <div className="truncate font-display text-[15px] font-bold text-stone-900">{person.fullName}</div>
          <div className="text-[11px] text-stone-500">{editMode ? 'Editing' : 'Viewing'}</div>
        </div>
        <button className="rounded-md p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700" onClick={onClose} title="Close">
          <Icon name="x" size={14} />
        </button>
      </div>

      <div className="overflow-y-auto p-1.5">
        {!editMode ? (
          <>
            <Item icon="eye" onClick={() => onAction('view')}>View details</Item>
            <Item icon="target" onClick={() => onAction('center')}>Center on this person</Item>
            <div className="mx-1 my-2 rounded-lg bg-amber-50 px-2.5 py-2 text-[11.5px] leading-snug text-amber-800">
              The tree is locked for browsing.
              <button className="ml-1 font-semibold underline" onClick={() => onAction('unlock')}>
                Unlock editing
              </button>
            </div>
          </>
        ) : (
          <>
            <Item icon="pencil" onClick={() => onAction('edit')}>Edit details</Item>
            <Item icon="target" onClick={() => onAction('center')}>Center on this person</Item>

            <Section>Add relative</Section>
            <Item icon="users" onClick={() => onAction('addParents')}>
              {hasParents ? 'Add adoptive / foster parents' : 'Add parents'}
            </Item>
            <Item icon="heart" onClick={() => onAction('addSpouse')}>Add spouse</Item>
            <Item icon="userPlus" onClick={() => onAction('addChild')}>Add child</Item>
            <Item icon="userPlus" disabled={!hasParents} hint="Add parents first" onClick={() => onAction('addSibling')}>
              Add sibling
            </Item>

            <Section>Link existing person</Section>
            <Item icon="link" onClick={() => onAction('linkParent')}>As parent…</Item>
            <Item icon="link" onClick={() => onAction('linkSpouse')}>As spouse…</Item>

            <Section>Arrange</Section>
            <Item icon="chevL" disabled={sibCount < 2} hint="No siblings to reorder" onClick={() => onAction('moveLeft')}>
              Move left among siblings
            </Item>
            <Item icon="chevR" disabled={sibCount < 2} hint="No siblings to reorder" onClick={() => onAction('moveRight')}>
              Move right among siblings
            </Item>

            <Section>Remove</Section>
            <Item icon="unlink" disabled={!hasParents} hint="No parent links" onClick={() => onAction('unlinkParent')}>
              Unlink parents…
            </Item>
            <Item icon="unlink" disabled={!hasSpouse} hint="No spouse links" onClick={() => onAction('unlinkSpouse')}>
              Unlink spouse…
            </Item>
            <Item icon="trash" danger onClick={() => onAction('delete')}>Delete person…</Item>
          </>
        )}
      </div>
    </div>
  );
}
