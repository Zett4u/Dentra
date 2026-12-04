# 01 — Architecture and Global Active Branch Context

## Single Source of Truth

DENTRA resolves the operational branch from a single server-persisted context resolved per request via `App\Http\Middleware\ResolveBranchContext`:

1. Requests arrive with either an explicit `X-Branch-Id` header or the authenticated user's session key `active_branch_id`.
2. When neither is present, `ResolveBranchContext` selects the user's first active `BranchMembership` row or, for `org_owner` / `admin` users without explicit branch rows, the tenant's first active branch.
3. The resolved branch context is bound to `App\Support\Tenancy\BranchContext` and shared with Inertia props (`branch: { id, name }`).

## Global Branch Switchers

Both desktop and mobile navigation surfaces update the same `active_branch_id` session endpoint (`POST /app/context/switch-branch` handled by `FrontendFoundationController::switchBranch()`):

- **Desktop Profile Dropdown**: `resources/js/Components/ui/AppShellLayout.tsx` (`[data-testid="switch-branch-select"]`)
- **Mobile Clinic Navigation Hub (Drawer & Page)**: `resources/js/Components/mobile/MobileBottomNav.tsx` (`#mobile-switch-branch`) and `resources/js/Pages/More/Index.tsx` (`#more-switch-branch`)

On switch:
1. `FrontendFoundationController::switchBranch()` validates that the authenticated user holds an active `BranchMembership` on the target branch or holds an organization-wide `org_owner` / `admin` role in the same tenant. Unauthorized cross-tenant or unassigned branch switches return `403`.
2. Session `active_branch_id` is updated and `context.branch_switched` is recorded in the audit log.
3. Client navigation reloads Inertia props and resets active branch state across `Calendar.tsx` and `CreateAppointmentModal.tsx`.

## Elimination of Secondary Branch Selectors

No appointment modal, calendar toolbar, or quick-booking sheet renders its own branch selector dropdown. All booking, rescheduling, slot queries, capacity checks, and directory filters read exclusively from the Global Active Branch:

- `AppointmentCalendarController` (`index`, `events`, `slots`, `capacity`, `patients`, `reschedule`, `appointmentsDirectoryResponse`) resolves `(int) $branchContext->getBranchId()` directly and ignores client `?branch_id=` query overrides.
- `StoreAppointmentRequest` and `RescheduleAppointmentRequest` do not accept client `branch_id` input.
- `CreateAppointmentAction` and `RescheduleAppointmentAction` fail closed with `403 UNAUTHORIZED_BRANCH` if any caller passes a mismatched `branch_id` outside `(int) $branchContext->getBranchId()`.
