# DENTRA V2 — Staging Smoke Test Results

**Date:** 2026-11-25  
**Target:** `https://clinicstaging.xoftwarex.com`  
**Status:** **NOT EXECUTED — STAGING DEPLOYMENT HELD (AWAITING PHASE 2 APPROVAL & SSH/DOKPLOY ACCESS)**

---

## Pre-Deploy Probe Observed
- `curl -I -s --max-time 10 https://clinicstaging.xoftwarex.com`: `HTTP/2 302` (existing staging deployment is live).

## Pending Post-Deploy Smoke Test Checklist
To be executed immediately after staging deployment completes:
1. Verify deployed Git SHA on staging matches the pushed checkpoint commit.
2. Verify `/health` / `/up` and `/login` return HTTP `200` and `/build/manifest.json` resolves cleanly.
3. Verify synthetic login and role-specific dashboards (Reception, DCC, Admin).
4. Verify DCC + Reception shared queue, check-in, walk-in, and doctor priority.
5. Verify Patient Workspace, Digital Index Card, billing/invoices, and encounter completion.
6. Verify staging `laravel.log` and container logs (`app`, `web`, `worker`, `scheduler`) show no 500 errors.
