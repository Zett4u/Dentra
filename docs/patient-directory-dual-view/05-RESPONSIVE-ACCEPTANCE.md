# 05 — Responsive Acceptance (1440×900, 1366×768, 768×1024, 390×844)

Executed with `node tests/e2e/patient_directory_dual_view_acceptance.mjs` against live local Docker (`http://127.0.0.1:8000/app/patients`):

| Viewport | Scroll Overflow | Control Panel Width Parity | List Row Height | Action Center Delta | Chart Column |
|---|---|---|---|---|---|
| Desktop `1440×900` | `false` (`1440 = 1440`) | `1302px` (Card = List) | `53px` | `0px` | Visible |
| Laptop `1366×768` | `false` (`1366 = 1366`) | `1228px` | `53px` | `0px` | Visible |
| Tablet `768×1024` | `false` (`768 = 768`) | `718px` (Card = List) | `53px` | `0px` | Visible |
| Mobile `390×844` | `false` (`390 = 390`) | `358px` (Card = List) | `51px` | `0px` | Hidden cleanly |

- Console errors: `[]`; Page errors: `[]`; HTTP >= 400 errors: `[]`; `Open Record` navigated to `http://127.0.0.1:8000/app/patients/1?tab=overview`.
