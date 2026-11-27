# DENTRA V2 — Engineering Toolkit Integration

**Date:** 2026-11-25  
**Branch:** `development/module-3`  
**Frozen Staging Baseline:** `91e4961e410dc4adb951094e8484337cd9cb7f68`

---

## 1. Integrated Tools & Pinned Revisions

| Tool | Responsibility | Repository URL | License | Pinned Version / Commit | Antigravity Integration Location |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Ponytail** | Engineering discipline, source inspection, minimal diffs, reuse | `https://github.com/DietrichGebert/ponytail` | MIT | `ebd8654c2c627f721eb8f9c0d1bd4090a29f9e10` | `AGENTS.md` (repo root) + `.agents/skills/ponytail/SKILL.md` |
| **Browser Use** | Real browser automation, workflow & console/network verification | `https://github.com/browser-use/browser-use` | MIT | `browser-use==1.0.8` (`browser-harness==0.1.13`, upstream `94784c1f7ecb6b0a5f565b7f9fba59e395b7e048`) | `~/.local/bin/browser-use` + `~/.agents/skills/browser-use/SKILL.md` (and `~/.gemini/skills/browser-use/SKILL.md`) |
| **UI UX Pro Max** | Design intelligence, design-system tokens, accessibility & responsive quality | `https://github.com/nextlevelbuilder/ui-ux-pro-max-skill` | MIT | `ui-ux-pro-max-cli@2.15.0` (upstream `8db36338810d0942567b97ce439affd1619fcf31`) | `.agents/skills/ui-ux-pro-max/` (plus `banner-design`, `brand`, `design`, `design-system`, `slides`, `ui-styling`) |
| **Humanizer** | Natural, direct, professional healthcare prose for UI copy & docs | `https://github.com/blader/humanizer` | MIT | `a32f24407364c74c812b43c15926d05608bee1e072` | `.agents/skills/humanizer/SKILL.md` |

---

## 2. Installation Procedures Executed

1. **Ponytail:**
   - Copied `AGENTS.md` to `/home/zendrick/projects/Clinic/AGENTS.md` and `skills/ponytail/SKILL.md` + `LICENSE` to `.agents/skills/ponytail/`.
   - Preserved existing `.agents/rules/dentra-ux-ui.md` and `.agents/rules/obsidian-command-center.md`.
2. **Browser Use:**
   - Installed `uv 0.13.10` to `/home/zendrick/.local/bin/uv`.
   - Ran `~/.local/bin/uv tool install browser-use==1.0.8` (Python `3.11.18`).
   - Ran `~/.local/bin/browser-use skill install` and `~/.local/bin/browser-use --doctor`.
3. **UI UX Pro Max:**
   - Installed `ui-ux-pro-max-cli@2.15.0` globally via `pnpm add -g ui-ux-pro-max-cli`.
   - Ran `uipro init --ai antigravity` in `/home/zendrick/projects/Clinic`.
4. **Humanizer:**
   - Installed `SKILL.md` and `LICENSE` into `/home/zendrick/projects/Clinic/.agents/skills/humanizer/`.

---

## 3. Security & Governance Considerations
- **No Cloud Keys Required:** Browser Use operates locally without a Browser Use Cloud key (`cloud key: none`).
- **Clinical & Financial Safety:** Browser Use must never alter real patient records, process real payments, send real receipts, or run destructive actions; all tests use synthetic accounts and isolated data.
- **No Workflow Redesign:** UI UX Pro Max and Humanizer improve visual/UX quality and copy clarity without changing routes, API contracts, database schemas, clinical terminology, or documented workflows.
- **Safety Gate Passed:** Existing `129` uncommitted files at start of integration were preserved untouched (now `139` including new `.agents/skills/*` and `AGENTS.md`); no `git reset`, `checkout`, `stash`, `commit`, `push`, or `deploy` was executed.

---

## 4. Validation Evidence & Known Limitations
- **Ponytail:** `AGENTS.md` and `.agents/skills/ponytail/SKILL.md` verified present and readable.
- **UI UX Pro Max:** `python3 .agents/skills/ui-ux-pro-max/scripts/search.py "dental clinic" --design-system -p "DENTRA"` executed cleanly (`exit 0`), returning Healthcare/Dental palette, typography, and pre-delivery checklist.
- **Humanizer:** `.agents/skills/humanizer/SKILL.md` verified present in project `.agents/skills/`.
- **Browser Use (`1.0.8`) Limitation:** `browser-use --doctor` detected `/home/zendrick/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`, and `browser-use` Python stdin (`new_tab("http://127.0.0.1:8000/login")`) ran cleanly, but Chromium failed to launch with `libnspr4.so: cannot open shared object file` (`exit 127`) in WSL, and `chrome_devtools` MCP is not exposed in this session.
  - **Remediation (requires user/sudo):** `sudo apt-get install -y libnspr4 libnss3 libatomic1` in WSL (or enable Chrome remote debugging on host).

---

## 5. Update & Removal Instructions
- **Ponytail:** Remove `AGENTS.md` and `.agents/skills/ponytail/`.
- **Browser Use:** Update with `uv tool upgrade browser-use`; remove with `uv tool uninstall browser-use` and `rm -rf ~/.agents/skills/browser-use ~/.gemini/skills/browser-use ~/.copilot/skills/browser-use`.
- **UI UX Pro Max:** Update with `pnpm add -g ui-ux-pro-max-cli@latest && uipro update`; remove with `uipro uninstall --ai antigravity` and `pnpm remove -g ui-ux-pro-max-cli`.
- **Humanizer:** Remove `.agents/skills/humanizer/`.
