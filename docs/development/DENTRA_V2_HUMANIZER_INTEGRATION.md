# DENTRA V2 — Humanizer Integration

**Date:** 2026-11-25  
**Official Repository:** `https://github.com/blader/humanizer`  
**Pinned Commit:** `a32f24407364c74c812b43c15926d05608bee1e072`  
**License:** MIT  
**Installation Location:** `.agents/skills/humanizer/SKILL.md` (project-scoped)

---

## 1. Purpose & Scope
Humanizer improves the clarity and natural tone of DENTRA's written content:
- Patient-facing messages and appointment notifications
- Empty states, error messages, and success notices
- Form labels, onboarding instructions, help docs, release notes, and developer docs

---

## 2. Hard Restrictions
Humanizer must **never**:
- Change source code identifiers, API contracts, or database column names
- Alter clinical terminology, medical instructions, or clinical meaning
- Modify financial amounts, dates, or legal/compliance statements
- Remove required warnings or disclaimers, invent information, or optimize text to evade AI detectors

---

## 3. Validation & Limitations
- **Discovery Validation:** `.agents/skills/humanizer/SKILL.md` and `.agents/skills/humanizer/LICENSE` are installed in the project's `.agents/skills/` root alongside `ponytail` and `ui-ux-pro-max`.
- **Limitation:** No mass rewrite of existing documentation or UI copy was performed during installation.
