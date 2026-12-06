export type Gender = 'male' | 'female' | 'other';
export type UnionStatus = 'married' | 'divorced';
export type RelationType = 'biological' | 'adoptive';

export interface Person {
  id: string;
  fullName: string;
  gender: Gender;
  /** ISO-like date, may be partial: YYYY, YYYY-MM or YYYY-MM-DD. Empty string = unknown. */
  birthDate: string;
  deathDate: string;
  isLiving: boolean;
  photoUrl: string;
  customNotes: string;
  siblingOrder: number;
}

/** A marriage / partnership. partnerIds has 2 entries, or 1 for a single-parent family. */
export interface Union {
  id: string;
  partnerIds: string[];
  status: UnionStatus;
  displayOrder: number;
}

export interface ParentChildLink {
  id: string;
  unionId: string;
  childId: string;
  relationType: RelationType;
  displayOrder: number;
}

export interface TreeMeta {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
}

export interface TreeData {
  persons: Record<string, Person>;
  unions: Record<string, Union>;
  links: Record<string, ParentChildLink>;
}

export const emptyTreeData = (): TreeData => ({ persons: {}, unions: {}, links: {} });

/* ---------- display settings ---------- */

export type CardScale = 'compact' | 'default' | 'large';
export type DateFormat = 'YYYY-MM-DD' | 'DD/MM/YYYY' | 'MMM DD, YYYY';
export type AncestorDepth = 2 | 3 | 4 | 0; // 0 = unlimited
export type DescendantMode = 'children' | 'children_spouses' | 'grandchildren' | 'unlimited';

export interface ViewSettings {
  showAge: boolean;
  twoLineName: boolean;
  showNotes: boolean;
  scale: CardScale;
  dateFormat: DateFormat;
  ancestorDepth: AncestorDepth;
  descendantMode: DescendantMode;
}

export const defaultSettings: ViewSettings = {
  showAge: true,
  twoLineName: false,
  showNotes: false,
  scale: 'default',
  dateFormat: 'YYYY-MM-DD',
  ancestorDepth: 3,
  descendantMode: 'grandchildren',
};

/** JSON backup format */
export interface TreeBackup {
  app: 'family-tree';
  version: 1;
  name: string;
  exportedAt: string;
  persons: Person[];
  unions: Union[];
  parentChildLinks: ParentChildLink[];
}
