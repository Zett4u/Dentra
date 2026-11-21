# 07 — Branch Export and Tenant Isolation

**Domain:** Multi-Branch Data Scoping & Multi-Tenant Boundary Isolation  
**Scope:** Individual Branch Export (`scope = branch`)  
**Repository:** `/home/zendrick/projects/Clinic`

---

## 1. Architectural Scope

In a multi-branch dental network:
- A clinic owner oversees all branches.
- A branch administrator or branch manager is responsible for operations within their specific branch.
- Individual branches require localized data exports for branch-level operational reviews, tax filing, local clinical audits, or branch divestiture.

Under no circumstances may an individual branch export leak another branch's private appointments, queue logs, or workforce schedules, nor may any export cross tenant boundaries.

---

## 2. Branch-Scoped Export Filtering

When `scope === 'branch'`, `TenantDataExportService` applies strict branch-scoped query constraints across every exported dataset:

```php
if ($scope === 'branch' && $branchId) {
    // Branches
    $branchesQuery->where('id', $branchId);

    // Patients assigned to this branch
    $patientIds = PatientBranchAssignment::withoutGlobalScopes()
        ->where('tenant_id', $tenantId)
        ->where('branch_id', $branchId)
        ->pluck('patient_id')
        ->all();
    $patientsQuery->whereIn('id', $patientIds);

    // Visits at this branch
    $visitsQuery->where('branch_id', $branchId);
    $visitIds = (clone $visitsQuery)->pluck('id')->all();

    // Clinical ledgers, notes, tooth records scoped to branch visits
    $ledgersQuery->whereIn('visit_id', $visitIds);
    $notesQuery->where(function ($q) use ($branchId, $visitIds) {
        $q->where('branch_id', $branchId)->orWhereIn('visit_id', $visitIds);
    });
    $toothRecordsQuery->whereIn('visit_id', $visitIds);

    // Appointments & Queues
    $appointmentsQuery->where('branch_id', $branchId);
    $queueQuery->where('branch_id', $branchId);

    // Billing & Payments
    $invoicesQuery->where('branch_id', $branchId);
    $invoiceIds = (clone $invoicesQuery)->pluck('id')->all();
    $paymentsQuery->whereIn('invoice_id', $invoiceIds);

    // Workforce & Schedules
    $branchUserIds = BranchMembership::withoutGlobalScopes()
        ->where('tenant_id', $tenantId)
        ->where('branch_id', $branchId)
        ->pluck('user_id')
        ->all();
    $usersQuery->whereIn('id', $branchUserIds);
    $dentistProfilesQuery->where('primary_branch_id', $branchId);
    $schedulesQuery->where('branch_id', $branchId);
}
```

---

## 3. Strict Multi-Tenant Boundary Enforcement

1. **Foreign Branch ID Tampering Blocked:**
   If a user submits `branch_id` belonging to Tenant B while operating in Tenant A:
   ```php
   $branchBelongsToTenant = Branch::withoutGlobalScopes()
       ->where('id', $branchId)
       ->where('tenant_id', $tenantId)
       ->exists();
   if (! $branchBelongsToTenant) {
       return false; // Denied (fail-closed)
   }
   ```
2. **Branch Membership Validation for Administrators:**
   A branch administrator can only export the branch where they hold active `branch_admin` standing:
   ```php
   $hasBranchAdmin = $user->branchMemberships()
       ->where('tenant_id', $tenantId)
       ->where('branch_id', $branchId)
       ->where('role', 'branch_admin')
       ->where('status', 'active')
       ->exists();
   ```
3. **Download Isolation:**
   When downloading an archive via `/app/foundation/exports/{export}/download`:
   `DataExportAuthorizationService::canDownloadExport` validates that:
   - The export belongs to the user's active tenant (`$export->tenant_id === $tenantId`).
   - If the export is branch-scoped, the downloading administrator holds authorized standing for that branch.
   - Non-owner and non-admin users (e.g. reception staff, patients, external users) are strictly denied with HTTP 403 Forbidden.

---

## 4. Automated Verification Results

- Verified in `OperationsModeAndSubscriptionPortabilityTest::test_complete_business_export_and_branch_scoped_export_generation`:
  - `business` export creates archive with `branch_id = null`.
  - `branch` export creates archive strictly scoped to `branch_id`.
  - Checksums and AES-256-GCM encrypted envelopes verified.
- Verified in `ClinicalDataExportIntegrityTest::test_tenant_isolation_prevents_tenant_b_from_downloading_tenant_a_export`:
  - Cross-tenant download attempts are rejected with HTTP 403 Forbidden.
