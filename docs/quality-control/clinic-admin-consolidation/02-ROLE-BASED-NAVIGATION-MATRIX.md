# 02 — Role-Based Navigation Matrix

## Enforced Sidebar & Backend Authorization Policy

| Module | Route | Clinic Admin (`org_owner` / `admin`) | Reception (`staff`) | Doctor (`doctor`) |
| :--- | :--- | :--- | :--- | :--- |
| **Admin Overview** | `/app/admin` | Yes (Top of Administration nav) | No | No |
| **Reception** | `/app/staff/dashboard` | According to capability (`queue.manage` / `queue.view`) | Yes | Only if `all_in_one` preset + queue capability |
| **Doctor Command Center** | `/app/dcc` | According to clinical capability | No | Yes |
| **Calendar** | `/app/calendar` | Yes | Yes | Yes (scoped) |
| **Follow-Up Center** | `/app/follow-ups` | Yes | Operational permissions | Clinical permissions |
| **Patient Records** | `/app/patients` | Yes | Operational permissions | Clinical permissions |
| **Clinic Packages & Services** | `/app/admin/packages-services` | **Yes (Administrator Only)** | **No (HTTP 403)** | **No (HTTP 403)** |
| **Billing** | `/app/billing` | Yes | Limited operational permissions | Only if explicitly authorized |
| **Staff Management** | `/app/admin/staff` | Yes | No (HTTP 403) | No (HTTP 403) |
| **Doctors & Verification** | `/app/admin/doctors` | Yes | No (HTTP 403) | No (HTTP 403) |
| **Workforce Schedules** | `/app/admin/schedules` | Yes | No (HTTP 403) | No (HTTP 403) |
| **Branch Management** | `/app/admin/branches` | Yes | No (HTTP 403) | No (HTTP 403) |
| **Roles & Permissions** | `/app/admin/roles` | Yes | No (HTTP 403) | No (HTTP 403) |
| **Management Reports** | `/app/admin/reports` | Yes | No (HTTP 403) | No (HTTP 403) |
| **Clinic Settings** | `/app/admin/settings` | **Yes (Administrator Only)** | **No (HTTP 403)** | **No (HTTP 403)** |
| **Audit & Activity Logs** | `/app/audit-logs` | Authorized admin | No (HTTP 403) | No (HTTP 403) |

## Separation of Patient-Facing Package Information vs. Package Management
- **`modules.packages`** (`$canReadBilling`): Governs patient-facing package visibility inside Patient Records and the Digital Index Card (`GET /app/patients/{patient}/packages`, `POST /app/patients/{patient}/packages/enroll`, `POST /app/patients/packages/{patientPackage}/payments`). Preserved for authorized operational billing workflows.
- **`modules.package_management`** (`$isTenantWideAdminRole`): Governs the sidebar link and administrative console **Clinic Packages & Services** (`/app/admin/packages-services`, `/app/billing/packages*`, `/app/admin/service-catalog*`). Restricted strictly to Clinic Owners and Clinic Administrators on both frontend and backend.
