# 05 — Service & Procedure Fee Catalog Consolidation

## Objective
Unify **Clinic Packages** and **Clinic Service & Procedure Fee Catalog** into one administrator-only panel (**Clinic Packages & Services**) at `/app/admin/packages-services`, while keeping their underlying canonical database tables (`clinic_packages` and `procedure_templates`) separate and intact.

## Implementation
1. **Single Sidebar Entry (`resources/js/Components/ui/AppShellLayout.tsx` & `resources/js/lib/mobileNav.ts`)**:
   - Replaced the old `Clinic Packages` sidebar link with **`Clinic Packages & Services`** (`/app/admin/packages-services`), visible only when `canSeePackageManagement` is true (Clinic Owner / Clinic Administrator).
2. **Unified Admin Console (`app/Http/Controllers/Web/ClinicPackagesServicesController.php` & `resources/js/Pages/Admin/PackagesServices.tsx`)**:
   - **Tab 1 — Clinic Packages (`ClinicPackagesPanel`)**: Reuses the canonical `ClinicPackageListingService` and `CreateClinicPackageAction` / `UpdateClinicPackageAction` / `ArchiveClinicPackageAction` endpoints (`POST /app/billing/packages`, `PUT /app/billing/packages/{package}`, `POST /app/billing/packages/{package}/archive`), preserving the Page 119 contractual edit-lock rule when active patient enrollments exist.
   - **Tab 2 — Service & Procedure Fee Catalog (`ServiceCatalogPanel`)**: Provides Add Service (`POST /app/admin/service-catalog`), Search by trigger keyword or procedure name, Edit Service (`PUT /app/admin/service-catalog/{template}`), and Activate/Deactivate (`POST /app/admin/service-catalog/{template}/active`) backed directly by `procedure_templates`.
3. **Clinic Settings Cleanup (`resources/js/Pages/Admin/Preferences.tsx`)**:
   - Removed the duplicate service catalog table and form from Clinic Settings and replaced it with a direct shortcut card linking to `/app/admin/packages-services?tab=services`.
   - Removed the obsolete **Default Clinical Chart View** 3-option selector (`digital_index_card`, `odontogram`, `split`).
4. **Canonical DIC Integration & Historical Fee Integrity**:
   - Digital Index Card Quick Add and the Procedure Catalog (`GET /app/clinical/procedure-templates` via `GetProcedureTemplatesAction`) read active rows from the same `procedure_templates` table.
   - Updating a catalog default fee modifies only `procedure_templates.default_fee`; fees already recorded on `visit_treatment_ledgers` and `invoices` are immutable snapshots and remain unchanged.
