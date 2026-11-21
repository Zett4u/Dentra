# 01 — Current Operations Mode Audit

**Domain:** DENTRA V2 Core Operations & Access Governance  
**Scope:** Multi-Tenant Clinic Operations Modes (`solo_practice`, `team_based`)  
**Repository:** `/home/zendrick/projects/Clinic`  
**Execution Context:** Staging Branch

---

## 1. Executive Summary

An architectural audit of DENTRA V2's tenant operational configuration revealed that operational modes (`solo_practice`, `team_based`, `custom`) were previously treated partially as descriptive profile metadata rather than authoritative runtime constraints governing navigation and operational action routing. 

Furthermore, `custom` / "Custom / Hybrid Mode" was identified as an unnecessary operational abstraction that created ambiguity between dedicated administrative duties and clinical practitioners.

Per architectural requirements, the operations mode architecture has been consolidated into two strict, distinct models:
1. **Team-Based Practice (`team_based`)**: Standard staffed clinic model where roles are cleanly segregated. The Clinic Administrator focuses strictly on administration, workforce scheduling, branch configuration, packages, billing governance, and management reports. Receptionists manage the queue and front desk. Verified dentists operate in the Doctor Command Center (DCC).
2. **Solo Practice / All-in-One (`solo_practice`)**: Designed for solo practitioners or single-doctor clinics where the Clinic Administrator is also the treating dentist and front-desk operator. An explicit server-authorized operational override grants the administrator direct access to Reception, DCC, Digital Index Card (DIC), Appointment Calendar, Patient Records, and Billing without logging out or switching accounts.
3. **Removal of `custom`**: The obsolete `custom` / hybrid mode option has been removed from visible settings and unified under the two definitive operating paradigms.

---

## 2. Database Schema & Migration Foundation

The tenant and branch operations mode is supported by canonical columns in the local database:

- `tenants.operations_mode`: `enum('solo_practice', 'team_based', 'custom') DEFAULT 'team_based'`
- `branches.operations_mode`: `enum('inherited', 'solo_practice', 'team_based', 'custom') DEFAULT 'inherited'`
- `tenant_memberships.operational_preset`: `string(40) NULL`
- `branch_memberships.operational_preset`: `string(40) NULL`

### Schema Migration Reference

Migration: `database/migrations/2026_01_01_000065_add_flexible_operations_mode_and_branch_capabilities.php`

```php
Schema::table('tenants', function (Blueprint $table) {
    if (! Schema::hasColumn('tenants', 'operations_mode')) {
        $table->enum('operations_mode', ['solo_practice', 'team_based', 'custom'])
            ->default('team_based')
            ->after('default_clinical_chart');
    }
});

Schema::table('branches', function (Blueprint $table) {
    if (! Schema::hasColumn('branches', 'operations_mode')) {
        $table->enum('operations_mode', ['inherited', 'solo_practice', 'team_based', 'custom'])
            ->default('inherited')
            ->after('status');
    }
});
```

---

## 3. Operational Mode Resolution Hierarchy

Operational mode resolution is enforced centrally in `app/Domains/Navigation/Services/NavigationCapabilityModel.php` and `app/Domains/Subscription/Services/CapabilityResolverService.php`:

```php
$tenantOperationsMode = $tenantContext?->getOperationsMode()
    ?: ($tenantContext?->getTenant()?->operations_mode ?? 'team_based');
$branchOperationsMode = $branchContext?->getOperationsMode();
$effectiveMode = ($branchOperationsMode && $branchOperationsMode !== 'inherited')
    ? $branchOperationsMode
    : $tenantOperationsMode;
```

1. **Branch Override**: If the active branch defines an explicit non-inherited mode (`solo_practice` or `team_based`), the branch mode governs that branch's workspace.
2. **Tenant Default**: If the branch is set to `inherited` (or branch context is null), the clinic-wide `tenants.operations_mode` governs.

---

## 4. Key Security & Compliance Rules

1. **No Spoofed Identities:** When a Solo Practice Administrator performs clinical or billing actions, audit logs record the administrator's authentic user ID (`actor_id = admin.id`), preserving non-repudiation.
2. **Team-Based Protection:** Administrators in a Team-Based clinic cannot inadvertently conduct clinical encounters or alter the clinical workspace unless they hold verified doctor standing.
3. **Subscription Supremacy:** Operations mode does not bypass subscription read-only mode. If the subscription is expired, operational mutations remain strictly blocked across both modes.
