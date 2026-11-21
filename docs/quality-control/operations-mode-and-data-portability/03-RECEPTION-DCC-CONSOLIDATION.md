# 03 — Reception and Doctor Command Center Consolidation

**Domain:** Operational Workspace Consolidation  
**Scope:** Segregation of Front Desk vs Clinical Command vs Administration  
**Repository:** `/home/zendrick/projects/Clinic`

---

## 1. Architectural Mandate

In multi-tenant clinic operations:
1. **Front-Desk Reception (`/app/staff/dashboard`)**: The operational intake hub for walk-in arrivals, queue triage, patient check-in, appointment status management, and immediate billing handoff.
2. **Doctor Command Center (`/app/dcc`)**: The practitioner's clinical cockpit for real-time patient queue calling, chairside consultations, and instant entry into the Digital Index Card (`/app/clinical/workspace`).
3. **Clinic Administration (`/app/admin`)**: The executive management console for clinic settings, branch profiles, workforce schedules, catalogs, reports, and data portability.

Prior to consolidation, overlapping role checks caused administrators in staffed clinics to see operational reception and clinical workspaces by default, cluttering the administrative workflow.

---

## 2. Dynamic Operational Resolution

### Team-Based Staffed Clinic
- **Administrator Navigation:** In Team-Based mode, the administrator defaults strictly to `/app/admin`. The sidebar hides `Reception` and `Doctor Command Center` (`modules.reception = false`, `modules.dcc = false`).
- **Staff Navigation:** Receptionists and dental assistants see `Reception` as their primary workspace (`modules.reception = true`). Administrative pages and the Doctor Command Center are strictly hidden and forbidden.
- **Doctor Navigation:** Doctors see the `Doctor Command Center` (`modules.dcc = true`). Reception queue and administrative pages are hidden.

### Solo Practice / All-in-One
- **Single Practitioner Efficiency:** The Clinic Administrator operates both the front desk and the treatment operatory.
- **Operational Override:** Both `modules.reception = true` and `modules.dcc = true` are exposed to the administrator in navigation.
- **Direct Workspace Entry:** The administrator can call a patient from the queue, initialize a visit, record clinical treatments in the Digital Index Card, and issue invoices without account-switching.
- **Audit Integrity:** Every action is attributed to the real administrator account (`actor_type = 'user'`, `actor_id = admin.id`), preventing credential sharing and fabricated identities.

---

## 3. UI Navigation Implementation (`AppShellLayout.tsx`)

In `resources/js/Components/ui/AppShellLayout.tsx`:

```tsx
const opsMode = tenant?.operations_mode ?? 'team_based';
const isSoloMode = opsMode === 'solo_practice';

const canSeeReception = serverModules
    ? Boolean(serverModules.reception)
    : (isDoctor ? isSoloMode : (isAdmin ? isSoloMode : Boolean(userCaps['queue.view'] || userCaps['queue.manage'])));

const canSeeDcc = serverModules
    ? Boolean(serverModules.dcc)
    : ((isDoctor || (isAdmin && isSoloMode)) && Boolean(userCaps['visits.open'] || userCaps['clinical_records.read']));
```

This enforces that:
- Server-authoritative `effective_access.modules` governs directly on the client.
- In Team-Based mode, the administrator's navigation stays clean and focused on practice administration.
- In Solo Practice mode, the administrator has immediate, seamless access to Reception and the Doctor Command Center.
