# Installing the DENTRA Agent Rules in Google Antigravity

1. Open **the actual DENTRA repository root** in Antigravity. Make sure Git is initialized and your current work is backed up or committed.
2. Copy `AGENTS.md` into the **repository root** alongside your project files. Google Antigravity discovers project-level agent rules from `AGENTS.md`. Avoid installing these project-specific rules as global instructions; they should not govern unrelated repositories.
3. Keep `DENTRA_SPRINT_0_FIRST_RUN_PROMPT.md` and `README_SETUP.md` in a team docs folder or at the root as needed.
4. Open a **new Antigravity chat** for this repository and paste the entire contents of `DENTRA_SPRINT_0_FIRST_RUN_PROMPT.md` as the first user instruction. The agent should first audit and decide the stack, not instantly replace it.
5. Check the reports in `docs/architecture/` and the test evidence. Approve major framework/database changes only after reviewing the ADR and rollback plan. Require branch-based implementation and a test run before merging.
6. After the stack decision, take the next ticket from the approved `docs/planning/SPRINT_BACKLOG.md` and work in small, testable batches.

## Antigravity workspace rule alternative

You can manage workspace rules via Antigravity's Customizations > Rules > Workspace screen. Its documentation also supports `AGENTS.md`, `GEMINI.md`, and `.agents/rules/*.md` in the repository.

## Working baseline

The full DENTRA manuscript and 12-month master plan were available while drafting these prompts, but **the actual source repository was not supplied to the assistant**. Therefore these files cannot verify installed packages, existing code quality or migration safety.

## Sources for provider-specific instructions

- Antigravity rules: https://antigravity.google/docs/rules/
- Laravel framework release notes: https://laravel.com/framework/docs/releases
- MediaPipe Face Landmarker: https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker
