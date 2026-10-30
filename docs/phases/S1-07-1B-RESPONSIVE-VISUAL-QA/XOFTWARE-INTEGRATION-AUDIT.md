# S1-07.1B — Xoftware X Integration Audit

## 1. Subscription & Entitlement Enforcement
- `AppointmentCalendarController` and `CreateAppointmentAction` resolve tenant subscription state via `EntitlementResolver`.
- When a tenant subscription is in read-only mode (`isReadOnly === true`), `Calendar.tsx` displays `calendarReadOnlyBanner`, hides `+ New Appointment`, disables click-to-book, and `CreateAppointmentAction` rejects write attempts with `403 SUBSCRIPTION_EXPIRED_READ_ONLY`.

## 2. Identity & Capability Resolution
- All calendar routes enforce `TenantContext`, `BranchContext`, and `CapabilityResolver` (`appointments.view`, `appointments.create`) without modifying Xoftware X OAuth2/PKCE or webhook contracts.

