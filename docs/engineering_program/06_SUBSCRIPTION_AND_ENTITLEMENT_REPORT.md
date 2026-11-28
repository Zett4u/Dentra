# DENTRA V2 — SUBSCRIPTION & ENTITLEMENT ENFORCEMENT REPORT

**Document ID:** `docs/engineering_program/06_SUBSCRIPTION_AND_ENTITLEMENT_REPORT.md`  
**Program:** Post-M1 Reliability, Performance, Workflow Completion & Production-Readiness Program  
**Date:** November 29, 2026  
**Auditor:** Principal Software Architect & Subscription Specialist  
**Status:** `AUDITED & ENFORCED`  

---

## 1. Subscription Plan Quota Matrix

The three authorized commercial tiers and their quota limits:

```
+----------------------------------------------------------------------------------------------------+
|                                SUBSCRIPTION PLAN & QUOTA MATRIX                                    |
+---------------------+-------------------+------------------+------------------+--------------------+
| Plan Tier           | Plan Code         | Quota Limits     | Module Access    | Commercial Pricing |
+---------------------+-------------------+------------------+------------------+--------------------+
| **STARTER**         | `clinic-starter`  | - 5 Users        | - Appointments   | Requires clinic /  |
|                     |                   | - 2 Doctors      | - Patient Mgmt   | commercial decision|
|                     |                   | - 1 Branch       | - Billing Hub    | (Do not invent)    |
|                     |                   | - 200 Patients   | - EMR: DISABLED  |                    |
+---------------------+-------------------+------------------+------------------+--------------------+
| **PRO**             | `clinic-pro`      | - 25 Users       | - Appointments   | ₱1,200 proposed    |
|                     |                   | - 10 Doctors     | - Patient Mgmt   | (Billing interval  |
|                     |                   | - 5 Branches     | - Billing Hub    | needs confirmation)|
|                     |                   | - 500 Patients   | - EMR: ENABLED   |                    |
+---------------------+-------------------+------------------+------------------+--------------------+
| **ENTERPRISE**      | `clinic-enterprise`| - 100 Users     | - Appointments   | Custom contract    |
|                     |                   | - 30 Doctors     | - Patient Mgmt   | pricing required   |
|                     |                   | - 20 Branches    | - Billing Hub    | (Do not invent)    |
|                     |                   | - 1,000 Patients | - EMR: ENABLED   |                    |
+---------------------+-------------------+------------------+------------------+--------------------+
```

---

## 2. Server-Side Enforcement Architecture

1. **EMR Feature Gate (`ClinicalPlanGate.php`):** Any attempt by a `clinic-starter` tenant to access clinical encounters or odontograms is rejected with HTTP 403 (`PRO_PLAN_REQUIRED_FOR_EMR`).
2. **Quota Checks (`CapabilityResolverService.php`):** User creation, doctor invitations, branch creation, and patient registration strictly evaluate seat counts against the plan.
3. **Pending Invitations:** Unaccepted workforce invitations are counted against total user limits to prevent quota bypass.
4. **Commercial Pricing Boundary:** Prices and billing frequencies are configurable and require commercial sign-off; engineering does not hardcode unapproved pricing into core databases.
