# 03 — Card View & List View Dual Display Implementation

## View Switcher Control
- Added `filterTrailing?: React.ReactNode` to `resources/js/Components/ui/TableToolbar.tsx` so the compact `Card View` / `List View` segmented toggle (`patients-display-mode-toggle`) sits right beside the `All` / `Assign` / `Unassign` filter bar without altering any other `TableToolbar` pages.
- Buttons:
  - `Card View` (`data-testid="patients-view-mode-card"`, `aria-pressed={displayMode === 'card'}`) — **initial default**.
  - `List View` (`data-testid="patients-view-mode-list"`, `aria-pressed={displayMode === 'list'}`).
- Persists preference cleanly in `window.localStorage` (`dentra.patients.directory.displayMode`) with safe SSR/storage fallback to `'card'`.

## Shared Dataset & State
- Card View and List View share the exact same `tableData`, `searchQuery`, `assignmentTab`, `doctorFilterId`, `directorySorting` (`SortingState`), `directoryPaginationMeta`, and `directoryPaginationInertia` props.
- Toggling between Card View and List View preserves search, filter, sort order, and pagination without triggering duplicate network fetches.
