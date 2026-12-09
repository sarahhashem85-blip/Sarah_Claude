# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

**Flowlane**: a Kanban project-management web app in vanilla HTML/CSS/JS, served and bundled by Vite and installable as a PWA. There is no framework, tests or linter. The only runtime external dependency is Google Fonts (Inter and Sora).

```powershell
npm install
npm run dev      # dev server with hot reload, http://localhost:5173
npm run build    # production bundle into dist/
npm run preview  # serve dist/ at http://localhost:4173 (service worker active here only)
```

`.claude/launch.json` has matching `flowlane-dev` and `flowlane-preview` entries. Both ports are `strictPort`, so a busy port fails rather than moving. To get the seed data back, clear the `flowlane:v1` key from localStorage.

`kanban.html` is the original single-file version the project was split from. It is no longer the source of truth; edit `index.html` and `src/`.

## File layout

- `index.html`: all markup (SVG icon sprite, sidebar, `#page-home`, `#page-board`, overlays). It loads `/src/styles.css` and `/src/main.js` (`type="module"`).
- `src/styles.css`, `src/main.js`: the CSS and JS from the single-file version. `main.js` now also imports `Cloud` and has the section 19 PWA addition.
- `src/cloud.js`: Supabase client and sync (see Persistence).
- `public/`: copied as-is to the site root: `manifest.webmanifest`, `icon.svg`, `sw.js`.

`main.js` is an ES module, so it runs in strict mode and its top-level names (`state`, `ui`, `board()`…) are **not** on `window`. Inline `on*=` attributes in the HTML cannot reach them; wire events in section 16 instead. From the devtools console, inspect state through `localStorage` or temporarily expose what you need.

**Service worker.** `public/sw.js` is registered only in production builds (`import.meta.env.PROD`, section 19 of `main.js`), so it never caches stale files during `npm run dev`. It is network-first for page loads and cache-first for other same-origin GETs and Google Fonts. Bump `CACHE` in `sw.js` when changing its caching logic.

The CSS and JS are each split into numbered sections. Each banner is a three-line comment (a `/* ====` rule, then `   N. NAME`, then a `==== */` rule), so search for the name, e.g. `13. DRAG AND DROP`. The two blocks each restart their numbering at 1. 
- **CSS:** 1 design tokens, 2 base, 3 app shell, 4 top header, 5 pages, 6 Kanban board, 7 modals/menus/toasts, 8 responsive.
- **JS:** 1 constants, 2 storage, 3 state (includes `seed()`), 4 utilities, 5 persistence/undo, 6 toasts, 7 filtering/sorting, 8 rendering, 9 floating menu, 10 task modal, 11 task actions, 12 column actions, 13 drag and drop, 14 overlays, 15 import/export, 16 event wiring, 17 keyboard shortcuts, 18 init (includes `normalise()`), 19 PWA service-worker registration.

## Architecture

**State.** A single global `state` object holds `{ activeBoardId, theme, me, boards[] }`. Each board holds `{ id, name, columns[], tasks[], activity[] }`. Tasks are a flat array per board, linked to a column by `colId`. Their order in the array is the manual display order within a column. A separate `ui` object holds the current page, search text, filters and sort. `ui` is **not** persisted.

**Accessors.** `board()`, `task(id)` and `column(id)` always resolve against the *active* board.

**Mutation pattern.** Every state change must follow this order:
1. `pushUndo()`: snapshots the whole state as JSON. The undo stack holds 30 entries, in memory only.
2. Mutate `state`.
3. `commit(activityHtml?)`: adds an entry to the activity log (kept to the newest 40 per board), saves with a 250 ms debounce, then calls `renderAll()`.

`commit()` does **not** push an undo snapshot itself; forgetting `pushUndo()` makes a change un-undoable. `undo()` (Ctrl+Z) replaces `state` wholesale with a parsed snapshot, so any reference to a board or task held across a mutation (for example in a toast callback) can go stale. There is no redo.

Activity text is raw HTML that gets rendered with `innerHTML`, so wrap any user-supplied string in `esc()`. The same applies to toast messages.

**Rendering.** `renderAll()` calls `renderChrome()`, `renderDashboard()` and `renderBoard()`. Each one rebuilds its region with `innerHTML` template strings. Nothing is diffed. Because the DOM is recreated on every render, board events go through **delegated listeners on `#board`** (`boardEl`): `click`, `contextmenu`, `dblclick`, capture-phase `keydown`/`blur`, `pointerdown`, and the drag events. Never attach listeners to individual cards or columns. Page navigation (`go(page)`) only sets `ui.page` and calls `renderChrome()`.

**Persistence.** `Store` (JS section 2) writes every save to two places:
- **Local copy** (`Local`): `window.storage` (the Claude artifact storage API), else `localStorage`, else an in-memory variable, all under the key `flowlane:v1`.
- **Supabase** (`src/cloud.js`, `Cloud`): project `idzfdnytdmbbjhcmhcso`, table `public.flowlane_state`, one row per user `{ user_id, data jsonb, updated_at }`. Each browser signs in with Supabase **anonymous auth**, and RLS limits a user to their own row. Saves are queued, so only the newest state is sent while an upsert is in flight.

`Store.save()` stamps `state.savedAt`. On load, the newer of the cloud and local copies wins. If Supabase can't be reached (or anonymous sign-ins are disabled in the dashboard), the app warns once and runs on the local copy only. Credentials come from `.env` (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`; see `.env.example`), and Vite reads it only at startup. With no `.env`, cloud sync is simply off. The schema lives in the Supabase project's migrations (`create_flowlane_state`), not in this repo.

On load, `normalise()` back-fills missing fields. When you add a new field to tasks or boards, add its default in three places: `normalise()`, `seed()`'s `mk()`, and `blankTask()`.

**Task modal.** The modal edits a deep-copied `draft`. Checklist, labels, comments and attachments change only the draft. The real state changes only when `saveTaskModal()` runs. Attachments store just the file name and size; nothing is uploaded.

**Column kinds.** The dashboard groups columns into todo, progress and done using `kindOf(col)`. It matches regexes against the column title and falls back to the column's position. `isDone()` and due-date warnings depend on this, so renaming columns can change the dashboard stats.

**Drag and drop.** Uses native HTML5 drag and drop.
- **Moving cards:** a shared `.placeholder` element shows the drop spot, then `moveTask(id, colId, index)` makes the move.
- **Reordering columns:** a `pointerdown` on a column header sets `draggable=true` on that column, and `cleanupDrag` clears it again. When a sort other than "manual" is active, the board still shows sorted order after a drop.

**Fixed data.** `MEMBERS` (5 people) and `LABELS` (7 labels) are constants, not user-editable. `state.me` is the member that activity is recorded under; you switch it from the sidebar user button.

**Theme.** The theme is set with `html[data-theme="light|dark"]`. Dark mode overrides the `:root` CSS tokens. Use the token variables (`--purple`, `--card`, `--text-2` and so on) rather than literal colours.

**Responsive.** Below 860px the sidebar turns into a drawer, and `placeSwitcher()` moves `#boardSwitcher` from the top bar into the active page's `[data-slot]`.

## Known quirks

- `exportBoard()` and `importBoard()` exist, but no UI control calls them.
- The Undo action in `deleteTask`'s toast pops the undo stack and splices the task back in by hand. It does not call `undo()`. If another change happens before that toast is clicked, the pop discards the wrong snapshot.
- Clicking a card's title waits 200 ms (`openTimer`) before opening the modal, so that a double-click can start an inline rename instead.
- Keyboard shortcuts live in section 17, and the shortcuts modal markup lists them too. Keep the two in sync.
