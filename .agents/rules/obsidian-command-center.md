---
trigger: always_on
description: Obsidian command center scope and evidence protocol for WS1
---
# Obsidian Command Center (WS1)

**Scope:** DENTRA V2: legacy parity, patients, clinical workflow and data migration. This rule belongs to **WS1 only**.

**Obsidian vault path (WSL):** `/mnt/c/Users/Zendrick/Development/XOFTWARE-DEVELOPMENT-HUB`
**Read first:** `/mnt/c/Users/Zendrick/Development/XOFTWARE-DEVELOPMENT-HUB/START-HERE.md`, `/mnt/c/Users/Zendrick/Development/XOFTWARE-DEVELOPMENT-HUB/01-WS1-DENTRA/Dashboard.md`, `/mnt/c/Users/Zendrick/Development/XOFTWARE-DEVELOPMENT-HUB/04-Governance/Definition-of-Done.md`, and the assigned task note under `/mnt/c/Users/Zendrick/Development/XOFTWARE-DEVELOPMENT-HUB/01-WS1-DENTRA/Tasks/`.

1. Operate exclusively in this repository for implementation. Do **not** edit the other workstream's source, migrations, configuration, tests, databases, infrastructure or deployments. Do not edit `/mnt/c/Users/Zendrick/Development/XOFTWARE-DEVELOPMENT-HUB/02-WS2-XOFTWARE-X` notes.
2. No arbitrary production access, no real patient data in vault, no pasted credentials, no CAPTCHA bypass.
3. For required cross-workstream action, create a **proposal only** in `/mnt/c/Users/Zendrick/Development/XOFTWARE-DEVELOPMENT-HUB/03-Shared-Integration/Change-Requests/` with evidence; the other workstream must separately authorize and implement it.
4. Write progress and sanitized evidence only to `/mnt/c/Users/Zendrick/Development/XOFTWARE-DEVELOPMENT-HUB/01-WS1-DENTRA`; use documented status values. An item is `verified` only with UI + independently checked backend/database + next-step usability + authorization tests + human sign-off.
5. Before a commit or deployment, check scope with `git diff` and `git status`; do not modify unknown files or reset unrelated work.
6. At task end update task/evidence note, identify observed vs reported outcomes and blockers, and recommend manual `python3 '/mnt/c/Users/Zendrick/Development/XOFTWARE-DEVELOPMENT-HUB/90-Tools/refresh_dashboards.py'`. Never claim this dashboard automatically watches the repo.

The vault is not a sandbox and these instructions do not constitute filesystem access controls.
