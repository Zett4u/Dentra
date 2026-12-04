# Security & Data Integrity Verification (`docs/appointment-package-calendar-polish`)

## Access Control & Isolation Controls

1. **Cancel Membership (`billing.write`) vs. Void Membership (`billing.void_invoice`)**
   - `PatientPackageController::authorizePackageMutation()` validates active tenant & branch contexts, active feature flag (`clinic_billing` / `billing`), non-read-only subscription (`!$effectiveAccess->isReadOnly()`), and role/team capability (`CapabilityResolver::can()`).
   - Staff without `billing.void_invoice` receive `403 Forbidden` even if calling `/void` directly via API; UI hides `Void Membership` when `permissions.can_void === false`.
   - Doctors or staff without `billing.write` cannot cancel packages (`403`).
2. **Cross-Tenant & Cross-Branch Fail-Closed Protection**
   - Package lookups use `where('tenant_id', $tenantId)->findOrFail($patientPackageId)` returning `404 Not Found` across tenant boundaries (no ID enumeration leak).
   - Non-org-admin actors from Branch B receive `403 Forbidden` when attempting to inspect or mutate packages owned by Branch A (`PatientPackageLifecycleTest` verifies both).
3. **Database Concurrency & Audit Immutability**
   - `PatientPackageLifecycleService::transitionLifecycle()` wraps state checks and updates inside `DB::transaction` with `lockForUpdate()`, preventing race conditions between concurrent cancellation, voiding, and payment posting requests.
   - Every transition writes sanitized context to `SecurityAuditService::logSecurityEvent()` (`billing.patient_package.cancelled` / `billing.patient_package.voided`).
   - Existing `PackagePayment`, `Invoice`, `PaymentTransaction`, and `VisitTreatmentLedger` rows remain completely immutable and preserved; cancellations/voids never issue unauthorized refunds or mutate historical amounts.
