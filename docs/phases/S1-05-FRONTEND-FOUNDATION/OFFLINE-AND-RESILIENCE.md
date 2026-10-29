# S1-05 — Offline, Degraded-State, and Resilience Report

## 1. Subscription Read-Only Mode & Degraded-State UI Handling

- **Server-Driven Subscription Banner (`AppShellLayout.tsx`):**
  - `NavigationCapabilityModel` resolves the active tenant's `SubscriptionState` (`active`, `trial`, `expiring`, `grace_period`, `expired`).
  - When a tenant enters `expired` (Read-Only Mode) or `grace_period`, `AppShellLayout` automatically renders an accessible `AlertBanner` at the top of the workspace and displays `Subscription Mode: Read-Only` in the security posture card.
- **Write Action Disabling (`RegistryShell.tsx`):**
  - In `Patients/RegistryShell.tsx`, `canCreatePatient` evaluates `permissions.canCreatePatient && !isReadOnly`. When the tenant subscription is in Read-Only mode or the user lacks `patients.create`, the `+ Register New Patient` button and registration submit action are disabled while read-only viewing and data portability remain accessible.

## 2. Explicit Loading, Empty, and Error States (`StateFeedback.tsx` & `DataTable.tsx`)

- **Loading Skeleton State (`LoadingSkeletonTable`):**
  - Exposes `role="status"`, `aria-busy="true"`, and `motion-reduce:animate-none` so screen readers announce loading transitions and users with `prefers-reduced-motion: reduce` do not experience pulsing animations.
- **Empty State (`EmptyStateCard`):**
  - Renders clear guidance and an optional primary action when a search filter or directory query returns zero records.
- **Error Recovery State (`ErrorStateCard`):**
  - Displays structured error codes (e.g., `ERR_REGISTRY_FETCH_TIMEOUT`) and an explicit `Retry Request` button (`onRetry`) so transient network interruptions in a clinic branch can be recovered without a full browser reload.
