import { useEffect, type ReactNode } from 'react';
import { Icon } from './Icons';

export function Modal({
  title,
  onClose,
  children,
  footer,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/40 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal
        className={`flex max-h-[90vh] w-full flex-col overflow-hidden rounded-2xl bg-paper shadow-2xl ${wide ? 'max-w-2xl' : 'max-w-md'}`}
      >
        <div className="flex items-center justify-between border-b border-stone-200 px-5 py-3.5">
          <h2 className="font-display text-lg font-bold text-stone-900">{title}</h2>
          <button className="rounded-md p-1 text-stone-500 hover:bg-stone-200" onClick={onClose} title="Close">
            <Icon name="x" size={18} />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-stone-200 bg-white/60 px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mb-3">
      <label className="label">{label}</label>
      {children}
    </div>
  );
}

export function GenderPicker({ value, onChange, disabled }: { value: 'male' | 'female' | 'other'; onChange: (g: 'male' | 'female' | 'other') => void; disabled?: boolean }) {
  return (
    <div className="flex gap-2">
      {(['male', 'female', 'other'] as const).map((g) => (
        <button
          key={g}
          type="button"
          disabled={disabled}
          onClick={() => onChange(g)}
          className={`flex-1 rounded-lg border px-3 py-1.5 text-sm capitalize transition ${
            value === g ? 'border-emerald-600 bg-emerald-50 font-semibold text-emerald-800' : 'border-stone-300 bg-white text-stone-600 hover:bg-stone-50'
          } disabled:opacity-60`}
        >
          {g}
        </button>
      ))}
    </div>
  );
}
