# Family Tree

A personal, focus-centric family tree app: React + TypeScript + Tailwind + Firebase (Auth + Firestore).

## Setup
1. Create a Firebase project, add a **Web app**, and copy its config into `.env` (see `.env.example`).
2. **Authentication** → enable Email/Password and/or Google.
3. **Firestore** → create a database, then publish `firestore.rules`
   (`firebase deploy --only firestore:rules`, or paste into the console Rules tab).
   The rules allow only `request.auth.uid == uid` to read/write `/users/{uid}/**`; everything else is denied.
4. `npm install && npm run dev`  (production: `npm run build`)

## Data model
```
/users/{uid}/trees/{treeId}                 { name, createdAt, updatedAt }
  /persons/{id}            { id, fullName, gender, birthDate, deathDate, isLiving, photoUrl, customNotes, siblingOrder }
  /unions/{id}             { id, partnerIds[1..2], status: married|divorced, displayOrder }
  /parentChildLinks/{id}   { id, unionId, childId, relationType: biological|adoptive, displayOrder }
  /snapshots/{id}          { label, createdAt, chunkCount, personCount } + /chunks/{n} (JSON text)
```
A single-parent family is a union with one partner. Dates may be partial (`1950`, `1950-03`, `1950-03-27`).
Photos uploaded in the editor are resized to ~220px and stored inline as data URLs (no Storage bucket needed); a pasted image URL also works.

## Using it
- **View only / Editing** toggle (top right) locks the tree; the context menu shows only view actions while locked.
- Click a card to focus it and open its menu. Drag to pan, wheel/pinch to zoom, ⌖ centres on the selected person, ⛶ fits the tree.
- **Ancestors** (top-left) and **Descendants** (bottom-left) selectors limit what is drawn around the focus person.
  Parents' other children (siblings) are always shown, so click a parent to browse their side (cousins).
- Click the heart between spouses to toggle married/divorced. Small ⇄ buttons swap spouse order or biological/adoptive parent sets;
  "Move left/right among siblings" is in the card menu.
- Trees menu (click the tree name): create, rename, switch, delete, export/import JSON, save/restore snapshots.
- **Export PNG** renders the whole current view at up to 3x resolution.

## Notes
- Writes are applied locally at once and synced by Firestore (offline cache enabled); the header shows Synced/Syncing.
- Importing a backup always creates a new tree, so it never overwrites existing data.
- The layout is deterministic per focus person; a person reachable by two paths (e.g. cousin marriages) is drawn once.
