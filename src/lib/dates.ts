import type { DateFormat, Person } from '../types';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface ParsedDate {
  y: number;
  m?: number;
  d?: number;
}

/** Accepts YYYY, YYYY-MM, YYYY-MM-DD. Returns null for empty / invalid input. */
export function parseDate(s: string | undefined): ParsedDate | null {
  if (!s) return null;
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(s.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = m[2] ? Number(m[2]) : undefined;
  const d = m[3] ? Number(m[3]) : undefined;
  if (mo !== undefined && (mo < 1 || mo > 12)) return null;
  if (d !== undefined) {
    const dim = new Date(y, mo!, 0).getDate();
    if (d < 1 || d > dim) return null;
  }
  return { y, m: mo, d };
}

export function isValidDateInput(s: string): boolean {
  return s.trim() === '' || parseDate(s) !== null;
}

const pad = (n: number) => String(n).padStart(2, '0');

export function formatDate(s: string | undefined, fmt: DateFormat): string {
  const p = parseDate(s);
  if (!p) return '';
  if (p.m === undefined) return String(p.y);
  if (p.d === undefined) {
    if (fmt === 'DD/MM/YYYY') return `${pad(p.m)}/${p.y}`;
    if (fmt === 'MMM DD, YYYY') return `${MONTHS[p.m - 1]} ${p.y}`;
    return `${p.y}-${pad(p.m)}`;
  }
  if (fmt === 'DD/MM/YYYY') return `${pad(p.d)}/${pad(p.m)}/${p.y}`;
  if (fmt === 'MMM DD, YYYY') return `${MONTHS[p.m - 1]} ${pad(p.d)}, ${p.y}`;
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
}

/** Age in whole years: at death if deceased, otherwise today. Returns null if it cannot be computed. */
export function computeAge(person: Person, now: Date = new Date()): number | null {
  const b = parseDate(person.birthDate);
  if (!b) return null;
  let end: ParsedDate;
  if (!person.isLiving && person.deathDate) {
    const d = parseDate(person.deathDate);
    if (!d) return null;
    end = d;
  } else if (!person.isLiving) {
    return null; // deceased with unknown death date
  } else {
    end = { y: now.getFullYear(), m: now.getMonth() + 1, d: now.getDate() };
  }
  let age = end.y - b.y;
  if (b.m !== undefined && end.m !== undefined) {
    if (end.m < b.m || (end.m === b.m && b.d !== undefined && end.d !== undefined && end.d < b.d)) age -= 1;
  }
  return age >= 0 && age < 150 ? age : null;
}

/** "1950-03-02 – 2020" style one-liner used on cards. */
export function lifeSpan(person: Person, fmt: DateFormat): string {
  const b = formatDate(person.birthDate, fmt);
  const d = person.isLiving ? '' : formatDate(person.deathDate, fmt);
  if (!b && !d) return person.isLiving ? '' : '';
  if (person.isLiving) return b ? `b. ${b}` : '';
  return `${b || '?'} – ${d || '?'}`;
}
