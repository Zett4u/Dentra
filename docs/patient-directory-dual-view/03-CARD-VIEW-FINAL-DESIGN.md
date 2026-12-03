# 03 — Card View Final Design

- **Purpose:** Detailed patient management with authorized actions (`Open Record`, `Appointment`, `Transfer`, `Release`) preserved.
- **Control Panel Parity & Spacing:**
  - `TableToolbar.tsx` uses unified compact chrome (`px-3.5 py-2.5 sm:px-5 sm:py-3`, `space-y-2.5`, `gap-2`) across both embedded and standalone modes.
  - On mobile (`< 768px`), the exact same standalone `<TableToolbar>` sits above both Card View and List View, eliminating control card width/padding/text shifts when toggling display modes (`toolbarWidth: 358px` identical in both views).
  - `All Activity Logs` and `Patient Registration` sit cleanly side-by-side (`grid-cols-2 gap-2`, `min-h-[38px]`) on mobile; `MobilePatientCard.tsx` uses compact `p-3.5 gap-2.5` and aligned action buttons while keeping every detail readable.
