# New Tenant Provisioning Report

**Provisioned Clinic Name:** `Dominguez Dental Aesthetic`  
**Unique Slug:** `dominguez-dental-aesthetic`  
**Primary Branch:** `Main Branch`  
**Internal IDs (Tenant ID, Branch ID, Owner User ID):** Stored in protected execution record `/root/phase8_backups/dominguez_prep_20261202T215103Z/protected-execution-record.json` (`chmod 600`), omitted from public repository docs per Phase 8 security rules.

## 1. Provisioning Method & State
Provisioned through DENTRA's built-in `App\Domains\Tenant\Services\TenantProvisioningService::provisionFromCentralAssertion()` with dedicated synthetic staging owner linkage, active `clinic-pro` entitlements (`["patients", "appointments", "emr", "clinic_billing"]`), `Main Branch` active, and isolated private storage directory created at `storage/app/private/tenants/<protected_id>` (`chmod 0750`, `www-data:www-data`).

## 2. Clean Empty-State Verification

| Entity / Table | Row Count in New Tenant |
|---|---:|
| `patients` | `0` |
| `appointments` | `0` |
| `patient_visits` | `0` |
| `invoices` | `0` |
| `visit_attachments` | `0` |
| `legacy_id_crosswalks` | `0` |

Zero real PHI, workforce accounts, clinical notes, or files were imported into the new tenant.

## 3. Access & Isolation Verification
- Authorized tenant owner `GET /app/foundation` → **`200 OK`**.
- Cross-tenant request `GET /app/patients/{otherTenantPatientId}` while scoped to `dominguez-dental-aesthetic` → **`404 Not Found`**.
- Non-member user (including Tenant `#15` owner) attempting to switch into `dominguez-dental-aesthetic` (`GET /app/patients`) → **`403 Forbidden`**.
- **Tenant `#15` Unchanged Confirmation:** `id: 15`, `name: "Dominguez"`, `slug: "clinic-da3e795e"`, branch `["asdasdasdasd"]`, `patients: 0` — zero alterations.

**Result:** **PASS**
