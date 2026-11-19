# 05 — Stage 8 Animation, Motion & Gesture Interaction Framework

- **Author:** `s8-arch-discovery` (Stage 8 Phase 0 & Phase 1 Mobile Architecture, Role/Navigation Matrix, Design System & Motion Framework Discovery Engineer)
- **Target Repository:** `/home/zendrick/projects/Clinic` (WS1 — DENTRA V2 Clinical Platform)
- **Date:** `2026-11-19` (UTC+8)
- **Motion Standard:** Clinical Precision, 120Hz GPU-Composited Hardware Acceleration, and Zero-Overhead Ergonomics

---

## 1. Motion Philosophy for Clinical Healthcare Applications

In consumer social media applications, exaggerated spring physics and playful bounce animations are common. In a **clinical dental healthcare platform**, animation serves a fundamentally different purpose:
1. **Spatial Clarity:** Helps clinicians and receptionists understand where modals, drawers, and appointment sheets originated and where they return upon dismissal.
2. **Immediate Tactile Feedback:** Confirms that a tap on a glass screen was registered by the system (critical when wearing examination gloves or operating at speed).
3. **Clinical Focus (Zero Gratuitous Bounce):** No distracting rubber-band oscillations or bouncy overshoot that delays user task completion or makes reading clinical notes feel unstable.
4. **Guaranteed 60fps / 120fps Rendering:** All animations must execute on the GPU compositor thread without stalling or janking the browser's main thread during background SSE data synchronization.

---

## 2. Animation Engine: Framework Evaluation & Technical Verdict

Stage 8 conducted a direct, evidence-backed evaluation comparing `motion` (`motion/react` v14.14 by Framer) against **Native Hardware-Accelerated CSS Transitions + Web Animations API (WAAPI) + Lightweight Pointer Gesture Primitives**:

### 2.1 Comparative Analysis

| Evaluation Dimension | `motion` (`motion/react` v14.14.0) | Native CSS + WAAPI + Pointer Gesture Primitives |
| :--- | :--- | :--- |
| **Dependency & Transitive Footprint** | Adds `motion`, `framer-motion`, `motion-dom`, `motion-utils` (**76 added packages**) | **0 packages added**; completely native to modern browser runtimes |
| **Production Bundle Weight** | **+35 kB to +50 kB gzipped** (Significant growth against Stage 7 entry bundle budget) | **0 kB added bundle weight**; zero impact on load performance |
| **Execution Threading** | Main JS thread evaluates physics equations on every frame; can hitch during concurrent DOM mutations | Offloads to GPU Compositor thread; zero main-thread CPU starvation |
| **React 19 Compatibility** | Dry-run verified compatible (`react: "^18.0.0 \|\| ^19.0.0"`), but potential hydration friction | 100% native; zero hydration mismatch risks in Inertia SSR or client renders |
| **Gesture Capabilities** | Declarative drag/pan props | Achieved cleanly via standard Pointer Events (`onPointerDown`, `onPointerMove`, `onPointerUp`) in <60 lines |
| **Accessibility Integration** | Requires `useReducedMotion()` wrapper hook | Handled natively by browser via `@media (prefers-reduced-motion: reduce)` |

### 2.2 Architectural Recommendation
- **Primary Standard for Stage 8:** **Native CSS GPU Transitions + Web Animations API (WAAPI) + Lightweight Pointer Event Gestures**.
  This guarantees that DENTRA V2 stays ultra-lightweight, achieves instant 120Hz responsiveness on mid-tier mobile devices, and avoids bundle bloat.
- **Conditional Inclusion:** Should multi-stage physics or complex layout re-ordering be required for a specific clinical feature later, `motion` is verified compatible and can be cleanly integrated without dependency issues.

---

## 3. Transition Timing, Curves & Motion Tokens

To maintain visual cohesion across the entire mobile application, all transitions use standardized duration and easing tokens:

```css
:root {
    /* Timing Tokens */
    --duration-instant: 100ms;
    --duration-fast: 150ms;
    --duration-normal: 220ms;
    --duration-sheet: 280ms;

    /* Easing Curves (Cubic Bezier) */
    /* Standard Ease-Out: Decelerates smoothly into final position */
    --ease-out-clinical: cubic-bezier(0.16, 1, 0.3, 1);
    /* Standard Ease-In: Accelerates out when dismissing */
    --ease-in-clinical: cubic-bezier(0.7, 0, 0.84, 0);
    /* Standard Ease-In-Out: Balanced for page-level crossfades */
    --ease-in-out-clinical: cubic-bezier(0.4, 0, 0.2, 1);
}
```

### 3.1 Interaction Easing Table

| Interaction Type | Duration | Easing Curve | Tailwind Utility Class |
| :--- | :---: | :--- | :--- |
| **Button / Tab Active Tap** | `100ms` | `ease-out` | `active:scale-95 transition-transform duration-100 ease-out` |
| **Bottom Nav Icon State Change** | `150ms` | `ease-out` | `transition-colors duration-150 ease-out` |
| **Bottom Sheet Entrance (Slide-Up)** | `280ms` | `cubic-bezier(0.16, 1, 0.3, 1)` | `transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]` |
| **Bottom Sheet Dismissal (Slide-Down)**| `220ms` | `cubic-bezier(0.7, 0, 0.84, 0)` | `transition-transform duration-200 ease-in` |
| **Backdrop Fade In / Out** | `200ms` | `ease-out` | `transition-opacity duration-200 ease-out` |
| **Accordion / Card Expand** | `180ms` | `cubic-bezier(0.16, 1, 0.3, 1)` | `transition-[height,opacity] duration-200 ease-out` |
| **Inertia Page Transition Crossfade** | `150ms` | `ease-out` | `animate-fade-in` (`180ms ease-out both`) |

---

## 4. Gesture Interaction Specifications

### 4.1 Bottom Sheet Drag-to-Dismiss Gesture
Mobile bottom sheets (e.g. Appointment Quick View, More Menu, Quick Ticket Intake) must support intuitive drag-to-dismiss:

```
  ┌────────────────────────────────────────────────────────┐
  │                    === Drag Handle ===                 │  <-- Pull Down
  │                                                        │
  │                   [Appointment Details]                │
  │                                                        │
  │                 Threshold: 40% Sheet Height            │
  │                 Velocity: > 0.5 px/ms                  │
  └────────────────────────────────────────────────────────┘
```

#### Gesture Mechanics:
1. **Touch Initiation:** Pointer down on the sheet header or drag handle records initial `startY = e.clientY`.
2. **Direct Tracking (`touch-action: pan-y`):**
   - As the user pulls downward (`currentY > startY`), the sheet follows 1:1 using `transform: translateY(${deltaY}px)`.
   - Pulling upward beyond `0px` applies resistance damping (`deltaY * 0.25`) to prevent awkward detachments.
3. **Release & Dismissal Threshold:**
   - On `pointerUp`, calculate `deltaY` and downward velocity `v = deltaY / timeDelta`.
   - **Dismiss Trigger:** If `deltaY > 0.4 * sheetHeight` OR `velocity > 0.5 px/ms`, animate smoothly to `100%` translation and call `onClose()`.
   - **Snap-Back Trigger:** If below thresholds, animate back to `translateY(0)` using `--ease-out-clinical`.

### 4.2 Horizontal Swipeable Tabs & Rail Navigation
On views with multi-tab switchers (such as the 7-Tab Patient Profile or Appointment Calendar Day-Selector):
- **Native CSS Scroll Snap:**
  ```css
  .scroll-snap-rail {
      display: flex;
      overflow-x: auto;
      scroll-snap-type: x mandatory;
      -webkit-overflow-scrolling: touch;
      scrollbar-width: none;
  }
  .scroll-snap-rail::-webkit-scrollbar {
      display: none;
  }
  .scroll-snap-item {
      scroll-snap-align: start;
      flex-shrink: 0;
  }
  ```
- **Benefits:** Completely leverages the browser's native touch-scroll engine with hardware acceleration, inertia, and rubber-banding. Zero custom JavaScript event listeners required.

### 4.3 Active Touch & Haptic Feedback
When an interactive card, tab, or button is touched:
- **Transform Feedback:** `active:scale-[0.97]` provides immediate visual confirmation of touch.
- **Surface Feedback:** Subtle dark tinting `active:bg-slate-100` or `active:bg-[#0e2238]` for dark buttons.
- **Web Vibration API (Optional Progressive Enhancement):**
  Where supported (`'vibrate' in navigator`), a light `5ms` micro-vibration pulse can be dispatched upon successful barcode scan or queue ticket check-in.

---

## 5. Accessibility & Motion Reduction Standard

Per WCAG 2.1 Criterion 2.3.3 (Animation from Interactions), animations must never trigger vestibular motion sickness or disorientation for users with vestibular disorders.

### 5.1 Strict `prefers-reduced-motion` Enforcement
The application enforces strict motion suppression across both CSS and JavaScript:

```css
@media (prefers-reduced-motion: reduce) {
    *,
    *::before,
    *::after {
        animation-duration: 0.01ms !important;
        animation-iteration-count: 1 !important;
        transition-duration: 0.01ms !important;
        scroll-behavior: auto !important;
    }

    .animate-fade-in {
        animation: none !important;
        opacity: 1 !important;
        transform: none !important;
    }
}
```

### 5.2 JavaScript Animation Guards
In any script computing programmatic animations or WAAPI transitions:
```typescript
export function shouldReduceMotion(): boolean {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
```
If `shouldReduceMotion()` returns true, all sheets and drawers snap open and closed immediately (`duration: 0`), preserving complete functional utility without animation.

---

## 6. Wave 2 Disjoint File Ownership Blueprint

To ensure that Wave 2 implementation proceeds smoothly with **ZERO merge conflicts** across multiple implementation agents, the mobile transformation work is partitioned into mutually exclusive file boundaries:

| Agent / Workstream Slice | Assigned File Ownership (Mutually Exclusive) | Key Scope & Deliverable Responsibilities |
| :--- | :--- | :--- |
| **Agent A: Mobile Navigation & Shell Lead** | • `resources/js/Components/ui/MobileBottomNav.tsx` *(New)*<br>• `resources/js/Components/ui/BottomSheet.tsx` *(New)*<br>• `resources/js/Components/ui/AppShellLayout.tsx` *(Mount bottom nav, safe areas, `hideBottomNav` prop)* | Creates core 5-tab bottom navigation, bottom sheet primitive, and integrates safe-area geometry into the shared layout shell |
| **Agent B: Home Command Center Lead** | • `app/Http/Controllers/Web/HomeController.php` *(New)*<br>• `resources/js/Pages/Home/Index.tsx` *(New)*<br>• `routes/web.php` *(Register `/app/home` strictly without touching existing routes)* | Implements the role-adaptive mobile command center, real summary metrics queries, and quick-action dispatcher |
| **Agent C: Mobile Calendar & Scheduling Lead** | • `resources/js/Pages/Appointments/Components/MobileAgendaView.tsx` *(New)*<br>• `resources/js/Pages/Appointments/Components/AppointmentQuickViewBottomSheet.tsx` *(New)*<br>• `resources/js/Pages/Appointments/Calendar.tsx` *(Responsive switch: Agenda on mobile, FullCalendar on desktop)* | Transforms mobile appointment calendar to high-velocity day/agenda view with bottom sheet quick actions while preserving desktop grid |
| **Agent D: Mobile Patients & Directory Lead** | • `resources/js/Pages/Patients/Components/MobilePatientCard.tsx` *(New)*<br>• `resources/js/Pages/Patients/Components/MobilePatientSearch.tsx` *(New)*<br>• `resources/js/Pages/Patients/RegistryShell.tsx` *(Card rail on mobile, preserving desktop table & 7-tab profile)* | Implements mobile patient cards, sticky search filter, and mobile-optimized 7-tab profile with full `DEC-01`..`DEC-09` preservation |
| **Agent E: Mobile More Hub & Admin Sheet Lead** | • `resources/js/Pages/More/Index.tsx` *(New)*<br>• `resources/js/Components/ui/MobileMoreSheet.tsx` *(New)* | Implements rich permission-filtered More Hub grouping Follow-Ups, Billing, Packages, Audit, and Admin tools |

**Zero Conflict Guarantee:** Every agent creates new modular files or edits single clearly-assigned components with disjoint imports. No two agents edit the same component simultaneously!
