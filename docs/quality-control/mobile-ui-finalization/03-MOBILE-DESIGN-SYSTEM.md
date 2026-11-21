# DENTRA V2 — Mobile Design System & Tokens

**Milestone:** Mobile UI Finalization  
**Repository:** `/home/zendrick/projects/Clinic`

---

## 1. Typography Hierarchy for Mobile

| Element | Size | Weight | Line Height | Usage |
|---|---|---|---|---|
| **App Bar / Header Title** | `text-lg` (18–20px) | `font-bold` (700) | `leading-snug` | Top mobile screen navigation bar |
| **Section Title** | `text-base` (16–17px) | `font-bold` (700) | `leading-snug` | Group headers, encounter headers, card titles |
| **Body / Card Title** | `text-sm` (14–15px) | `font-semibold` (600) | `leading-normal` | Procedure names, patient names, metric values |
| **Body Standard** | `text-xs` (12–13px) | `font-medium` (500) | `leading-relaxed` | Descriptions, timestamps, instructions |
| **Supporting / Meta** | `text-[11px]` (11px) | `font-medium` (500) | `leading-tight` | Tooth numbers, status badges, subtotals |
| **Financial Monospace** | `font-mono text-xs/sm` | `font-bold` (700) | `tabular-nums` | Fees, discounts, net, paid amounts, balances |

---

## 2. Touch Target & Accessibility Guidelines

- **Minimum Touch Target**: Minimum 44 × 44 CSS pixels for all interactive buttons, icon buttons, tabs, and form toggles (WCAG 2.2 Success Criterion 2.5.8).
- **Haptic & Visual Feedback**: `active:scale-[0.98] transition-all duration-150` on primary buttons and cards.
- **Form Controls**: Minimum 44px height for inputs and selects on mobile viewports to prevent iOS auto-zoom on input focus (16px base font size or properly configured viewport).
- **Spacing Scale**:
  - Screen edge margins: `px-4` (16px) on mobile viewports.
  - Card padding: `p-3.5` or `p-4`.
  - Gap between stacked cards: `space-y-3` or `gap-3`.

---

## 3. Brand Color System (Light Mode)

- **Primary Brand**: `#122a50` (Deep Midnight Navy) — Used for primary buttons, active tab indicators, and authoritative headers.
- **Secondary Accent**: `#2897b3` (Cyan Blue) — Used for active clinical findings, badges, and primary links.
- **Warm Accent**: `#c5a059` (Muted Gold) — Used for premium badges and billing accents.
- **Success / Paid**: `emerald-600` / `emerald-50` — Zero balance, completed treatments, verified status.
- **Warning / Partial**: `amber-600` / `amber-50` — Partial payments, pending approvals, scheduled treatments.
- **Danger / Due**: `rose-600` / `rose-50` — Outstanding balances, overdue follow-ups, cancellations.
- **Surfaces**: Crisp white (`bg-white`) on neutral slate (`bg-slate-50`) backgrounds with clean `border-slate-200` hairpins and `shadow-2xs`.
