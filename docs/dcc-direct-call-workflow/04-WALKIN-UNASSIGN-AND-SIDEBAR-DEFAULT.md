# 04 — Walk-In Assignment/Unassignment & Global Collapsed Sidebar Default

## 1. Global Collapsed Sidebar Default (`resources/js/Components/ui/AppShellLayout.tsx`)
- Scoped sidebar state cookie to user identity (`dentra_sidebar_open_u${resolvedUser.id}`), session-only (no 1-year persistence), ignoring/expiring legacy unscoped `dentra_sidebar_open`, and clearing sidebar state on logout.
- Every clinic role (`org_owner`, `admin`, `branch_admin`, `doctor`, `staff`, platform operator) now starts collapsed by default (`data-open="false"`, desktop rail `72px`; mobile drawer `data-mobile-open="false"`), while manual toggle works smoothly during the active session.

## 2. Walk-In Assignment, Reassignment & Unassignment
- **Files:** `app/Domains/Queue/Actions/AssignAlternateDentistAction.php`, `resources/js/Pages/Staff/Dashboard.tsx`, `resources/js/Pages/DCC/CommandCenter.tsx`.
- Supports assigning, reassigning, or unassigning waiting/pending walk-in tickets (`dentist_user_id: null`):
  - Returns walk-in tickets cleanly to `'pending'` and clears `scheduled_dentist_user_id` only for unassigned walk-ins (preserving scheduled appointments' original dentist).
  - Writes `QueueAssignmentLog` and `SecurityAuditService` audit events without deleting tickets or blocking authorized Reception/Doctor/Owner patient record views (`/app/patients/{id}`, `Pending Walk-ins`).
  - Both Reception (`Reassign or Unassign Dentist` modal with `__unassign__`) and DCC (`Unassign` button on assigned walk-ins) work cleanly while cross-tenant access remains blocked.
