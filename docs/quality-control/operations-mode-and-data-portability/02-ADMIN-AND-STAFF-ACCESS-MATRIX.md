# 02 — Administrator and Staff Access Matrix

**Domain:** Role-Based Access Control & Operations Mode Matrix  
**Scope:** Behavioral Differences between `team_based` and `solo_practice` Modes  
**Repository:** `/home/zendrick/projects/Clinic`

---

## 1. Access Matrix Overview

The following matrix documents the authoritative server-side module access and action capabilities across operational modes and roles:

| Module / Action | Team-Based Admin | Solo Practice Admin | Staff / Receptionist | Verified Doctor |
| :--- | :---: | :---: | :---: | :---: |
| **Admin Overview (`/app/admin`)** | ✅ Full Access | ✅ Full Access | ❌ Forbidden | ❌ Forbidden |
| **Staff & Team (`/app/admin/staff`)** | ✅ Full Access | ✅ Full Access | ❌ Forbidden | ❌ Forbidden |
| **Doctors & Verification (`/app/admin/doctors`)** | ✅ Full Access | ✅ Full Access | ❌ Forbidden | ❌ Forbidden |
| **Workforce Schedules (`/app/admin/schedules`)** | ✅ Full Access | ✅ Full Access | ❌ Forbidden | ❌ Forbidden |
| **Branch Management (`/app/admin/branches`)** | ✅ Full Access | ✅ Full Access | ❌ Forbidden | ❌ Forbidden |
| **Clinic Packages & Services (`/app/admin/packages-services`)** | ✅ Full Access | ✅ Full Access | ❌ Forbidden | ❌ Forbidden |
| **Clinic Settings (`/app/admin/settings`)** | ✅ Full Access | ✅ Full Access | ❌ Forbidden | ❌ Forbidden |
| **Data Exports (`/app/admin/exports`)** | ✅ Full Access | ✅ Full Access | ❌ Forbidden | ❌ Forbidden |
| **Reception & Queue (`/app/staff/dashboard`)** | ❌ Hidden from Nav | ✅ Accessible Override | ✅ Primary Workspace | ❌ Hidden |
| **Doctor Command Center (`/app/dcc`)** | ❌ Hidden from Nav | ✅ Accessible Override | ❌ Forbidden | ✅ Primary Workspace |
| **Digital Index Card (`/app/clinical/workspace`)** | ❌ Blocked | ✅ Accessible Override | ❌ Limited View | ✅ Full Clinical |
| **Calendar (`/app/calendar`)** | ✅ View / Manage | ✅ View / Manage | ✅ View / Manage | ✅ Doctor Schedule |
| **Patient Directory (`/app/patients`)** | ✅ View / Manage | ✅ View / Manage | ✅ View / Manage | ✅ View / Manage |
| **Billing & Payments (`/app/billing`)** | ✅ View / Manage | ✅ View / Manage | ✅ View / Cashiering | ❌ Limited View |
| **Data Export (When Expired)** | ✅ Owner / Admin | ✅ Owner / Admin | ❌ Forbidden | ❌ Forbidden |

---

## 2. Server Implementation References

### Navigation Module Visibility (`NavigationCapabilityModel.php`)

```php
// In Team-Based mode, administrators focus strictly on administration and do not enter Reception or DCC.
// In Solo Practice mode, administrators have an explicit operational override to access Reception and DCC.
$adminCanSeeReception = ($effectiveMode === 'solo_practice');
$adminCanSeeDcc = ($effectiveMode === 'solo_practice');

$isReceptionEligible = ($effectiveRole === 'staff')
    || ($isAdminRole && $adminCanSeeReception)
    || ($effectiveRole === 'doctor' && ($effectivePreset === 'all_in_one' || $effectiveMode === 'solo_practice'));
$canReadQueue = $isReceptionEligible && ($canManageQueue || ($isReadOnly && $can('queue.view')));
$canReadClinical = ($effectiveRole === 'doctor' && ($can('clinical_records.read') || $can('visits.open')))
    || ($isAdminRole && $adminCanSeeDcc && ($can('clinical_records.read') || $can('visits.open')));
```

### Capability Expansion (`CapabilityResolverService.php`)

```php
// Apply Solo Practice Administrator Operational Override
$isSoloAdmin = ($effectiveMode === 'solo_practice' && in_array($userRole, ['org_owner', 'admin', 'branch_admin'], true));
if ($isSoloAdmin) {
    $soloAdminCapabilities = array_merge(
        self::ALL_IN_ONE_CAPABILITIES,
        self::CLINICAL_CAPABILITIES,
        [
            'queue.view',
            'queue.manage',
            'patients.view',
            'patients.list',
            'patients.create',
            'patients.edit',
            'appointments.view',
            'appointments.create',
            'appointments.reschedule',
            'appointments.cancel',
            'appointments.manage_status',
            'reminders.view',
            'reminders.manage',
            'reminders.email',
            'billing.view',
            'billing.write',
            'billing.process_payment',
            'visits.open',
            'visits.complete',
            'clinical_records.read',
            'clinical_records.write',
            'clinical_notes.read',
            'clinical_notes.write',
            'odontogram.read',
            'odontogram.write',
            'xrays.view',
            'xrays.upload',
        ]
    );
    if (in_array($capability, $soloAdminCapabilities, true)) {
        $hasRolePermission = true;
    }
}
```

### Clinical Workspace Access (`InitializeClinicalEncounterAction.php`)

```php
$tenantOperationsMode = $tenantCtx->getOperationsMode();
$branchOperationsMode = $branchCtx?->getOperationsMode();
$effectiveMode = ($branchOperationsMode && $branchOperationsMode !== 'inherited') ? $branchOperationsMode : $tenantOperationsMode;
$isSoloAdminOverride = ($effectiveMode === 'solo_practice' && in_array($actorRole, ['org_owner', 'admin', 'branch_admin'], true));

$dentistProfile = $actor->getDentistProfile($tenantId);
$isAuthorizedClinician = $actorRole === 'doctor'
    || $isSoloAdminOverride
    || (in_array($actorRole, ['org_owner', 'admin', 'branch_admin'], true) && $dentistProfile && $dentistProfile->isVerified());

if (! $isAuthorizedClinician) {
    throw new AccessDeniedHttpException('UNAUTHORIZED_CLINICAL_WORKSPACE_ACCESS: Clinical encounter workspace is restricted to licensed dentists.');
}
```
