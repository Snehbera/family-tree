import { memo } from 'react';
import type { Person, ViewSettings } from '../types';
import type { Dims } from '../lib/layout';
import { computeAge, lifeSpan } from '../lib/dates';

interface Props {
  person: Person;
  x: number;
  y: number;
  dims: Dims;
  settings: ViewSettings;
  isFocus: boolean;
  active: boolean; // context menu open for this card
  onClick: (id: string) => void;
}

export function splitName(full: string): [string, string] {
  const parts = full.trim().split(/\s+/);
  if (parts.length < 2) return [full.trim(), ''];
  return [parts.slice(0, -1).join(' '), parts[parts.length - 1]];
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

const tint = {
  male: 'bg-male border-sky-300',
  female: 'bg-female border-rose-300',
  other: 'bg-other border-violet-300',
} as const;

export const PersonCard = memo(function PersonCard({ person, x, y, dims, settings, isFocus, active, onClick }: Props) {
  const age = settings.showAge ? computeAge(person) : null;
  const span = lifeSpan(person, settings.dateFormat);
  const [first, last] = splitName(person.fullName);
  const small = dims.fontSize - 1.5;

  return (
    <div
      data-person-id={person.id}
      role="button"
      tabIndex={0}
      onClick={(e) => {
        e.stopPropagation();
        onClick(person.id);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick(person.id);
        }
      }}
      className={`absolute flex cursor-pointer items-center gap-2 overflow-hidden rounded-xl border px-2 shadow-sm transition-shadow hover:shadow-md ${
        tint[person.gender]
      } ${isFocus ? 'ring-[3px] ring-emerald-600 ring-offset-2 ring-offset-paper' : ''} ${
        active ? 'shadow-lg ring-2 ring-stone-800' : ''
      } ${person.isLiving ? '' : 'saturate-[.8]'}`}
      style={{ left: x, top: y, width: dims.w, height: dims.h, fontSize: dims.fontSize }}
    >
      <div
        className="flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-white/80 bg-white/70 font-semibold text-stone-600"
        style={{ width: dims.avatar, height: dims.avatar, fontSize: dims.avatar * 0.36 }}
      >
        {person.photoUrl ? (
          <img src={person.photoUrl} alt="" className="h-full w-full object-cover" draggable={false} />
        ) : (
          initials(person.fullName)
        )}
      </div>
      <div className="min-w-0 flex-1 leading-tight" style={{ lineHeight: `${dims.line}px` }}>
        {settings.twoLineName && last ? (
          <>
            <div className="truncate font-semibold text-stone-900">{first}</div>
            <div className="truncate font-semibold text-stone-900">{last}</div>
          </>
        ) : (
          <div className="truncate font-semibold text-stone-900">{person.fullName}</div>
        )}
        {settings.twoLineName && !last && <div style={{ height: dims.line }} />}
        <div className="truncate text-stone-600" style={{ fontSize: small, lineHeight: `${dims.line - 2}px` }}>
          {span || ' '}
        </div>
        {settings.showAge && (
          <div className="truncate text-stone-500" style={{ fontSize: small, lineHeight: `${dims.line - 2}px` }}>
            {age === null ? ' ' : person.isLiving ? `Age ${age}` : `Died at ${age}`}
          </div>
        )}
        {settings.showNotes && (
          <div
            className="italic text-stone-500"
            style={{
              fontSize: small - 0.5,
              lineHeight: `${dims.line - 3}px`,
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
            }}
          >
            {person.customNotes || ' '}
          </div>
        )}
      </div>
    </div>
  );
});
