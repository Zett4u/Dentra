# 03 — DENTRA AI VERSUS SMART AUTOMATION CLASSIFICATION

**Document Reference:** `docs/capstone-audit/03-DENTRA-AI-VS-SMART-CLASSIFICATION.md`  
**Audit Date:** November 15, 2026  
**Auditor Roles:** Principal Software Architect, Healthcare Systems Analyst, AI Safety Architect, Technical Documentation Lead  
**Scope:** Technical demarcation between standard software, deterministic automation, image processing, generative AI, and regulated medical software.

---

## 1. Technical Classification Taxonomy

To ensure intellectual honesty, academic rigor, and patient safety, DENTRA establishes five (5) distinct technical categories. Ordinary deterministic logic or standard computer graphics must never be inflated as "artificial intelligence."

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                       DENTRA TECHNICAL TAXONOMY                             │
├────────────────────────────────┬────────────────────────────────────────────┤
│ 1. Standard System Function    │ Conventional CRUD, database transactions,  │
│                                │ auth, reporting, and private file storage  │
├────────────────────────────────┼────────────────────────────────────────────┤
│ 2. Rule-Based Smart Automation │ Deterministic state machines, scheduling   │
│                                │ algorithms, validations, and calculations  │
├────────────────────────────────┼────────────────────────────────────────────┤
│ 3. Visual Simulation / Graphics│ Client-side Canvas/SVG overlays, image     │
│                                │ transformations, CSS filters, 2D preview   │
├────────────────────────────────┼────────────────────────────────────────────┤
│ 4. AI-Assisted Functionality   │ Pretrained LLM querying approved catalog   │
│    (Proposed, Non-Clinical)    │ for general education; facial landmarks    │
├────────────────────────────────┼────────────────────────────────────────────┤
│ 5. Clinical AI                 │ Model-based diagnosis, automated triage,   │
│    (EXCLUDED FROM CAPSTONE)    │ autonomous treatment planning, X-ray reads │
└────────────────────────────────┴────────────────────────────────────────────┘
```

### Definitions:
1. **Standard System Functionality:** Conventional software operations, including database record management, session handling, encrypted storage, and responsive user interfaces.
2. **Rule-Based Smart Automation:** Logic that uses explicitly programmed deterministic conditions, validations, thresholds, finite state machines, or arithmetic formulas. It executes predictable, repeatable code paths with zero probabilistic inference.
3. **Visual Simulation / Standard Computer Graphics:** Client-side 2D coordinate calculations, affine transformations (scaling, rotation, translation), SVG template rendering, and Canvas pixel manipulation. These represent cosmetic graphic previews, not machine learning.
4. **AI-Assisted Functionality (Non-Clinical):** Software that integrates a machine learning model, pretrained large language model (LLM), or computer-vision landmark detector to perform a bounded, non-clinical task (e.g., answering patient questions about dental procedures based strictly on an approved clinic knowledge base).
5. **Clinical AI (Regulated & Excluded):** Statistical or deep-learning models intended to detect pathologies (e.g., caries, apical periodontitis), interpret medical radiographs, predict biological tissue movement, or autonomously prescribe treatments. **This is strictly excluded from DENTRA's scope.**

---

## 2. Comprehensive Capability Classification Matrix

| # | System Capability | Verified Location / Source | Technical Classification | Is it AI? | Technical Rationale & Boundary |
|---|---|---|---|:---:|---|
| 1 | **Appointment Conflict Detection** | `AppointmentSlotService.php` | Rule-Based Smart Automation | **NO** | Deterministic SQL/time-range comparison checking doctor weekly schedules, operating hours, lunch breaks, leave dates, and existing bookings. |
| 2 | **Appointment Status Lifecycle** | `AppointmentLifecycleController.php` | Rule-Based Smart Automation | **NO** | Finite State Machine (`scheduled` → `confirmed` → `in_progress` → `completed` / `cancelled` / `no_show`). |
| 3 | **Queue Progression & Chair Sessions** | `CallQueuePatientAction.php`, `dentist_chair_sessions` | Rule-Based Smart Automation | **NO** | Deterministic transition from waiting ticket to chair occupancy and completed discharge. |
| 4 | **Follow-Up Date Tracking & Reminders** | `FollowUpCenterController.php`, `clinical_follow_ups` | Rule-Based Smart Automation | **NO** | Calendar date queries checking recommended recall dates and dispatching email notifications. |
| 5 | **Outbound Email Cooldown Suppression** | `FollowUpCenterController.php` (line 104) | Rule-Based Smart Automation | **NO** | 60-second deterministic rate-limiting guard checking `last_delivery_attempt_at`. |
| 6 | **Payment Balance Calculation** | `Invoice.php`, `CreateInvoiceFromVisitAction.php` | Deterministic Arithmetic | **NO** | Simple arithmetic: $\text{Balance Due} = \text{Total} - \text{Discount} - \text{Paid Amount}$. |
| 7 | **Package Installment Plan Enforcer** | `ClinicPackageController.php`, `patient_packages` | Rule-Based Smart Automation | **NO** | Validates contracted installments, cumulative payments, and prevents editing once active. |
| 8 | **SOAP Notes Versioning & Concurrency Lock** | `ClinicalWorkspaceController.php`, `ClinicalNote.php` | Rule-Based Smart Automation | **NO** | Optimistic concurrency control checking version integer; blocks stale overwrites with HTTP 409. |
| 9 | **Automated Invoice Generation** | `CompleteClinicalEncounterAction.php` | Rule-Based Smart Automation | **NO** | Converts finalized treatment ledger line items into an authoritative billing invoice upon visit completion. |
| 10 | **In-Place Payment Recording (Staff Role)** | `ClinicalLedgerController.php` | Rule-Based Smart Automation | **NO** | Allows staff to increment `paid_amount` without invalidating the doctor’s immutable clinical signature. |
| 11 | **Tokenized Single-Use Confirmation Links** | `AppointmentTokenService.php`, `appointment_tokens` | Standard Security Functionality | **NO** | Cryptographic random 256-bit token with SHA-256 storage, 72-hour TTL, and single-use replay protection. |
| 12 | **AES-256-GCM Field-Level Encryption** | `PatientCryptoService.php` | Standard Security Functionality | **NO** | Symmetric cryptographic encryption of patient allergies and medical alerts with blind index HMAC. |
| 13 | **7-Factor Capability Authorization** | `CapabilityResolverService.php` | Rule-Based Security Automation | **NO** | Deterministic evaluation of status, tenant, branch, role, mode, overrides, and subscription tier. |
| 14 | **52-Tooth Interactive FDI Odontogram** | `ClinicalOdontogramController.php`, `OdontogramChart.tsx` | Standard Clinical Documentation | **NO** | Interactive SVG graphic representing adult (11–48) and pediatric (51–85) surfaces and conditions. |
| 15 | **Digital Index Card / Treatment Ledger** | `ClinicalLedgerController.php`, `TreatmentLedger.tsx` | Standard Clinical Documentation | **NO** | Historical tabular representation of patient procedures, teeth, notes, and fees across visits. |
| 16 | **Dental X-ray & Photo Attachment Storage** | `ClinicalAttachmentController.php`, `VisitAttachment.php` | Standard System Functionality | **NO** | Multi-part file upload, MIME validation, 5-image cap, private disk storage, and authorized binary streaming. |
| 17 | **PWA Manifest & App-Shell Caching** | `manifest.json`, `sw.js` | Standard Web Infrastructure | **NO** | Standard W3C web manifest for desktop/mobile home-screen launching and static asset caching. |
| 18 | **Onsite Maya Terminal Manual Recording** | `RecordPaymentTransactionAction.php` | Standard Business Functionality | **NO** | Recording reference numbers and payment amounts issued by physical Maya device. |
| 19 | **Patient Smile Photo Upload & Crop/Rotate** | *Proposed in 12-Month Plan (Stage 3C / M8)* | Standard Client-Side Media | **NO** | Browser HTML5 Canvas / File API manipulation for cropping and rotating client-submitted photographs. |
| 20 | **2D Brackets & Elastics Overlay** | *Proposed in 12-Month Plan (Stage 3C / M8)* | Visual Simulation / 2D Graphics | **NO** | 2D SVG/Canvas placement of cosmetic bracket templates and color selection over a user photograph. |
| 21 | **Whitening Appearance Slider** | *Proposed in 12-Month Plan (Stage 3C / M10)* | Visual Simulation / 2D Graphics | **NO** | Canvas brightness, contrast, and color-matrix filter adjustments to simulate cosmetic teeth lightening. |
| 22 | **Facial Landmark Smile Region Detection** | *Proposed in 12-Month Plan (Stage 3C / M9)* | AI-Assisted Image Processing | **YES** | Optional pre-trained computer-vision landmark model (e.g. MediaPipe) to detect lip contours for overlay anchor positioning. |
| 23 | **Patient Aesthetic Education Assistant** | *Proposed in 12-Month Plan (Stage 3B / M7)* | AI-Assisted Functionality | **YES** | Pretrained LLM constrained to clinic-approved procedure catalog via Retrieval-Augmented Generation (RAG) schema. |
| 24 | **Automated Radiographic Diagnosis** | *Explicitly Excluded* | Regulated Clinical AI | **EXCLUDED** | Autonomous detection of caries, abscesses, or periodontal bone loss on dental radiographs. |
| 25 | **3D Orthodontic Tooth Movement Prediction** | *Explicitly Excluded* | Regulated Clinical AI | **EXCLUDED** | Biomechanical modeling or predicting actual physiological tooth movement over time. |
| 26 | **Autonomous Treatment Plan Selection** | *Explicitly Excluded* | Regulated Clinical AI | **EXCLUDED** | Machine learning model prescribing or deciding clinical treatments for a patient. |

---

## 3. Detailed Boundary Analysis: "AI-Assisted Aesthetic Education & Virtual Smile Studio"

The proposed 12-month development plan introduces the composite feature: **"AI-Assisted Aesthetic Education and Virtual Smile Studio."** To prevent misleading academic panels or healthcare regulators, this capability must be broken down into its two separate components:

### Component A: AI-Assisted Aesthetic Education Assistant (True AI)
- **Technical Architecture:** A server-side integration (Laravel AI Gateway Service) connecting to an external pretrained LLM (e.g., Gemini API or Anthropic Claude API) via a secured, server-only API key.
- **Data Boundary & Retrieval (RAG):**
  - The model does **not** rely on general unconstrained web knowledge.
  - Queries are augmented exclusively with the **Clinic-Approved Aesthetic Procedure Catalog** (`aesthetic_procedures` table containing dentist-reviewed summaries of braces, clear aligners, composite bonding, porcelain veneers, and professional whitening).
- **Mandatory Safety Refusals (Guardrails):**
  - If a patient mentions acute symptoms (e.g., "throbbing toothache," "swollen gums," "bleeding," "loose tooth"), the AI **must immediately refuse** and instruct the patient to seek urgent in-person evaluation by a licensed dentist.
  - The AI **must never** emit diagnostic language: *"You have Stage 2 caries," "You require braces,"* or *"Veneers are the best treatment for you."*
  - The AI **must explicitly state uncertainty**: *"Only an in-person dental examination and diagnostic radiographs can determine the appropriate treatment for your specific oral anatomy."*
- **Schema Validation:** The LLM output is constrained to a structured JSON schema (`status`, `topics`, `explanation`, `alternatives`, `limitations`, `disclaimer_version`) and validated server-side prior to rendering in the patient portal.

### Component B: Virtual Smile Studio (Non-AI Computer Graphics)
- **Technical Architecture:** A client-side React/TypeScript component utilizing HTML5 `<canvas>` and SVG graphics.
- **Rendering Mechanism:**
  - The patient uploads a high-resolution frontal smile photograph.
  - A 2D SVG overlay containing dental bracket illustrations (traditional metal, clear ceramic) and selectable elastic ligatures (various colors) is mapped onto the smile region.
  - Positioning and scaling are performed **manually by the user** (or optionally initialized using client-side facial landmark detection).
- **Clinical Non-Predictive Disclaimer:**
  - The Smile Studio is an **illustrative cosmetic preview tool**, analogous to trying on virtual eyeglasses or makeup.
  - It does **not** simulate actual orthodontic force distribution, biological bone remodeling, occlusal alignment, or definitive clinical outcomes.
  - Every rendered image must be watermarked with a permanent, indelible label:  
    `"ILLUSTRATIVE VISUAL PREVIEW ONLY — NOT A CLINICAL OUTCOME PREDICTION"`.

### Naming Recommendation
Using "AI" for the entire composite feature is technically imprecise because the 2D braces overlay is standard computer graphics.
- **Recommended Academic Nomenclature:**  
  **"Patient Aesthetic Education and Illustrative Smile Preview"**
- **Sub-Component 1:** *AI-Assisted Educational Assistant (Pretrained LLM + Clinic Catalog)*
- **Sub-Component 2:** *Virtual Smile Studio (Interactive 2D Graphic Overlay)*

---

## 4. Legal & Regulatory Compliance Framework (RA 10173 & NPC Guidance)

Philippine healthcare and privacy laws impose strict requirements on dental software:

1. **Republic Act No. 10173 (Data Privacy Act of 2012):**
   - Health and medical records are classified as **Sensitive Personal Information (SPI)** under Section 3(l).
   - Under Section 12 and 13, processing SPI requires explicit, informed patient consent or direct necessity for medical treatment by healthcare providers.
   - **Zero Patient Health Information (PHI) to AI Providers:** Under no circumstances may patient medical alerts, dental histories, SOAP notes, full patient names, or raw radiographs be transmitted in prompt payloads to third-party AI APIs. Prompts must contain only anonymized procedure queries and catalog knowledge text.
2. **National Privacy Commission (NPC) Advisory 2024-04 (AI Guidelines):**
   - Mandates algorithmic transparency, risk assessments, and non-discrimination.
   - Precludes automated decision-making that produces legal or significant effects on individuals without human intervention. DENTRA strictly complies: **zero automated clinical decisions exist; the licensed dentist retains 100% decision authority.**
3. **Medical Device Software Regulations (Philippine FDA Draft MDSW Guidelines):**
   - Software intended for the diagnosis, prevention, monitoring, prediction, or treatment of medical/dental conditions constitutes **Software as a Medical Device (SaMD)** and requires formal medical device establishment licensing and certificate of product registration.
   - By strictly excluding automated radiograph diagnosis, pathology detection, and predictive clinical planning, **DENTRA operates as a Practice Management Platform and Educational Tool, not a regulated medical device.**
