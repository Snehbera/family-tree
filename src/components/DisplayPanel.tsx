import type { ReactNode } from 'react';
import type { AncestorDepth, CardScale, DateFormat, DescendantMode, ViewSettings } from '../types';

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-sm hover:bg-stone-100"
    >
      <span>{label}</span>
      <span className={`relative h-5 w-9 rounded-full transition ${checked ? 'bg-emerald-600' : 'bg-stone-300'}`}>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${checked ? 'left-[18px]' : 'left-0.5'}`} />
      </span>
    </button>
  );
}

function Segmented<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="flex overflow-hidden rounded-lg border border-stone-300 bg-white">
      {options.map(([v, label]) => (
        <button
          key={v}
          onClick={() => onChange(v)}
          className={`flex-1 px-2 py-1.5 text-xs transition ${value === v ? 'bg-emerald-700 font-semibold text-white' : 'text-stone-600 hover:bg-stone-100'}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="px-2 py-1.5">
    <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-stone-400">{label}</div>
    {children}
  </div>
);

export function DisplayPanel({ settings, onChange }: { settings: ViewSettings; onChange: (s: ViewSettings) => void }) {
  const up = <K extends keyof ViewSettings>(k: K, v: ViewSettings[K]) => onChange({ ...settings, [k]: v });
  return (
    <div
      className="absolute right-0 top-full z-40 mt-2 w-72 rounded-2xl border border-stone-200 bg-white p-2 shadow-xl"
      onClick={(e) => e.stopPropagation()}
    >
      <Toggle label="Show age" checked={settings.showAge} onChange={(v) => up('showAge', v)} />
      <Toggle label="Two-line names" checked={settings.twoLineName} onChange={(v) => up('twoLineName', v)} />
      <Toggle label="Show notes on cards" checked={settings.showNotes} onChange={(v) => up('showNotes', v)} />
      <Row label="Card size">
        <Segmented<CardScale>
          value={settings.scale}
          onChange={(v) => up('scale', v)}
          options={[['compact', 'Compact'], ['default', 'Default'], ['large', 'Large']]}
        />
      </Row>
      <Row label="Date format">
        <Segmented<DateFormat>
          value={settings.dateFormat}
          onChange={(v) => up('dateFormat', v)}
          options={[['YYYY-MM-DD', 'YYYY-MM-DD'], ['DD/MM/YYYY', 'DD/MM/YYYY'], ['MMM DD, YYYY', 'MMM DD, YYYY']]}
        />
      </Row>
    </div>
  );
}

/* Generation selectors shown in the canvas corners */

export const ancestorOptions: [AncestorDepth, string][] = [
  [2, '2 Generations'],
  [3, '3 Generations'],
  [4, '4 Generations'],
  [0, 'Unlimited'],
];

export const descendantOptions: [DescendantMode, string][] = [
  ['children', 'Children Only'],
  ['children_spouses', 'Children & Spouses'],
  ['grandchildren', 'Grandchildren'],
  ['unlimited', 'Unlimited'],
];

export function DepthSelect<T extends string | number>({
  label,
  value,
  options,
  onChange,
  position,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
  position: string;
}) {
  return (
    <div
      className={`absolute z-20 ${position} rounded-xl border border-stone-300 bg-white/95 p-2 shadow-md backdrop-blur`}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="mb-1 px-1 text-[10px] font-semibold uppercase tracking-wider text-stone-400">{label}</div>
      <select
        className="w-44 rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-sm outline-none focus:border-emerald-600"
        value={String(value)}
        onChange={(e) => {
          const found = options.find(([v]) => String(v) === e.target.value);
          if (found) onChange(found[0]);
        }}
      >
        {options.map(([v, l]) => (
          <option key={String(v)} value={String(v)}>{l}</option>
        ))}
      </select>
    </div>
  );
}
