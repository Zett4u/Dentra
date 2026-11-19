# 06 — DENTRA ACADEMIC REVISION DRAFT

**Document Reference:** `docs/capstone-audit/06-DENTRA-ACADEMIC-REVISION-DRAFT.md`  
**Audit Date:** November 15, 2026  
**Auditor Roles:** Academic Research Adviser, Healthcare Systems Analyst, Technical Documentation Lead  
**Important Notice:** *These proposed paragraphs are replacement-ready drafts intended for formal review. They must NOT be silently applied to the official capstone manuscript (`DENTRA (1).pdf`) without prior review and written sign-off from the research adviser and project stakeholders.*

---

## 1. Title, Cover & Subtitle Alignment

### Current Status (Cover, p. 1, p. 10)
```
DENTRA: An Integrated Web-Based Dental Practice Management System for Dominguez Dental Aesthetic in Silang, Cavite
```

### Recommendation
**Retain the approved title verbatim.** Do not modify the primary title to include "AI" or "Virtual Smile Studio," as doing so overstates the system's core purpose (which remains clinical practice management) and risks misrepresenting a secondary educational feature as the primary research deliverable.

*Optional Formal Academic Subtitle (if requested by panel):*
> *"DENTRA: An Integrated Web-Based Dental Practice Management Platform with Patient Self-Service Coordination for Dominguez Dental Aesthetic in Silang, Cavite"*

---

## 2. Chapter 1 — Introduction (Revision for Pages 4–5)

### Target Section
Manuscript Page 4, Paragraph 4, through Page 5, Paragraph 3.

### Current Text
> *"To address these identified needs, the researchers propose the development of DENTRA, an integrated web-based dental practice management platform designed to coordinate patient care, treatment workflows, clinical documentation, and financial records. The proposed system will incorporate appointment and follow-up management, treatment lifecycle management, electronic dental records, billing and payment management, and administrative access controls. A dedicated patient self-service portal will also be included... DENTRA will adopt Progressive Web Application (PWA) technology..."*

### Proposed Replacement Academic Text
> "To address these operational challenges, the researchers propose the design and development of **DENTRA**, an integrated web-based dental practice management platform engineered to coordinate patient care, clinical workflows, electronic documentation, and financial transactions. The proposed platform consolidates clinic operations across **six (6) major functional modules**: User and Access Management, Appointment and Follow-Up Management, Treatment Lifecycle Management, Electronic Dental Records Management, Billing and Payment Management, and a dedicated Patient Self-Service Portal.
> 
> Through its Patient Self-Service Portal, the system supports patient appointment requests, schedule monitoring, reminder notifications, billing transparency, and access to clinic-approved dental record summaries. Furthermore, to enhance patient engagement during initial consultations, the platform incorporates an optional educational guidance feature that allows patients to review general, dentist-approved cosmetic dental procedures and visualize illustrative two-dimensional (2D) cosmetic orthodontic previews. Crucially, all visual previews and educational outputs operate as non-diagnostic informational aids; clinical diagnosis, radiograph interpretation, and personalized treatment planning remain the sole prerogative of licensed dental practitioners.
> 
> DENTRA adopts Progressive Web Application (PWA) standards to provide convenient home-screen launching, branded application windowing, and static asset caching on compatible desktop and mobile devices. However, because healthcare documentation demands strict transactional integrity, all database-dependent operations require an active network connection to the centralized clinic database. In scenarios involving internet disruption, clinic operations are maintained through established manual paper-contingency procedures, followed by verification and digital reconciliation once network access is restored."

### Technical Justification
Accurately frames the six core modules, defines the non-diagnostic boundary of optional educational features, and eliminates false claims of offline database operation.  
**Required Approval:** Research Adviser & Lead Dentist.

---

## 3. Objectives of the Study (Revision for Pages 10–11)

### Target Section
Manuscript Pages 10–11, Section "Objective of the Study".

### Current Text (Pages 10–11)
> *Specific Objectives:*  
> *1. Design a system that is capable of: a. Managing appointments... b. Managing treatment workflow... c. Maintaining electronic dental records... d. Managing billing and payments... e. providing patient self-service...*  
> *2. Develop the proposed system using the following hardware and software requirements: a. PHP 8.5.12, Laravel 13.x, MySQL 8.4.8, and Redis 8.2.x... b. React 19.2.8, TypeScript 6.0.x, Vite 8.0.16, and Tailwind CSS 4.3.3...*

### Proposed Replacement Academic Text
> **Objective of the Study**
> 
> The general objective of this study is to design and develop **DENTRA: An Integrated Web-Based Dental Practice Management System for Dominguez Dental Aesthetic in Silang, Cavite**. The proposed system aims to integrate appointment scheduling, patient follow-up coordination, chairside treatment workflows, electronic clinical records, billing and payment tracking, and patient self-service capabilities into a secure, centralized Progressive Web Application (PWA). The platform seeks to support coordinated clinical and administrative practice management, maintain data privacy compliant with Republic Act No. 10173, and foster continuity of patient care through role-governed interfaces.
> 
> Specifically, the study aims to:
> 
> 1. **Design a comprehensive system architecture capable of:**
>    a. Managing multi-dentist appointment scheduling and follow-ups, supporting fixed-time appointments, open-time windows, walk-in patient accommodations, automated conflict checking, and multi-channel reminders;  
>    b. Orchestrating clinical treatment workflows, encompassing patient check-in, real-time queue progression, dental chair session management, consultation notes, and visit completion;  
>    c. Maintaining searchable electronic dental records, including 52-tooth FDI interactive odontograms, cryptographically signed and versioned SOAP clinical progress notes, treatment ledgers, and secure clinical attachments (radiographs and intraoral photographs);  
>    d. Administering billing and payment tracking, supporting itemized procedure invoicing, multi-installment treatment packages, partial payment running balances, and the manual recording and reconciliation of onsite Maya card terminal transactions;  
>    e. Providing role-based administrative governance and a patient self-service portal supporting account authorization, appointment tracking, released record access, and secure receipt retrieval; and  
>    f. Providing an illustrative, non-diagnostic patient exploration tool that combines dentist-approved aesthetic procedure education with interactive two-dimensional (2D) cosmetic orthodontic previews.
> 
> 2. **Develop the proposed web-based platform using verified modern software and hardware technologies:**
>    a. **Backend Stack:** PHP 8.2, Laravel 12.x framework, MySQL 8.4 relational database, and Redis 7.x for asynchronous queue management and caching;  
>    b. **Frontend Stack:** React 19.x, TypeScript 5.9, Vite 7.x, Tailwind CSS 4.x, and the Inertia.js client-server adapter;  
>    c. **Client Infrastructure:** Desktop workstations equipped with a dual-core 64-bit processor, 8 GB RAM, and a modern standards-compliant web browser (Chromium or WebKit); and mobile devices running Android 12+ or iOS 16+ supporting PWA installation; and  
>    d. **Server Infrastructure:** A Linux server environment configured with at least 4 vCPUs, 8 GB RAM, 100 GB SSD storage, and an Nginx reverse proxy.
> 
> 3. **Verify the system** through comprehensive automated unit testing, component integration testing, and end-to-end multi-role browser workflow simulations;
> 
> 4. **Evaluate the software quality** of the developed system in a clinic pilot environment using the applicable quality characteristics of the **ISO/IEC 25010:2023** Systems and Software Quality Requirements and Evaluation (SQuaRE) model; and
> 
> 5. **Formulate a structured deployment and implementation plan**, accompanied by operational runbooks and user manuals tailored for clinic administrators, licensed dentists, reception staff, and patient users.

### Technical Justification
Corrects all fictional software version numbers (PHP 8.5 → 8.2; Laravel 13 → 12; TypeScript 6.0 → 5.9; Vite 8.0 → 7.x; Redis 8.2 → 7.x), explicitly introduces Specific Objective 1f for the non-diagnostic aesthetic education and preview tool, and formalizes ISO 25010:2023 quality evaluation.  
**Required Approval:** Research Adviser & Capstone Defense Committee.

---

## 4. Time and Place of the Study (Revision for Page 15)

### Target Section
Manuscript Page 15, Section "Time and Place of the Study".

### Current Text
> *"The study is expected to begin in November 2026 and continue until a date to be determined, depending on the approved Capstone 2 schedule. The proponents aim to complete the development and testing of DENTRA within four to six months, subject to project requirements and the academic timeline of Kolehiyo ng Lungsod ng Dasmariñas."*

### Proposed Replacement Academic Text
> **Time and Place of the Study**
> 
> The study will be conducted in coordination with **Dominguez Dental Aesthetic**, located in Silang, Cavite, Philippines, with software engineering and preliminary laboratory testing taking place in the researchers' designated development environment at Kolehiyo ng Lungsod ng Dasmariñas.
> 
> To align with institutional curriculum requirements while accommodating comprehensive long-term practice management goals, the project is structured into two sequential execution phases:
> 
> 1. **Phase 1 — Academic Capstone Evaluation Baseline (November 2026 – April 2027 / 6 Months):**  
>    Focuses on the core development, multi-role workflow stabilization, security testing, and formal ISO/IEC 25010:2023 quality evaluation of DENTRA's six primary practice management modules. This phase constitutes the authoritative scope evaluated for the academic capstone defense.
> 
> 2. **Phase 2 — Extended Innovation & Multi-Branch Pilot Roadmap (May 2027 – October 2027 / 6 Months):**  
>    Proposed for post-defense operational enhancements, including the live deployment of patient-facing aesthetic education, two-dimensional smile preview rendering, and extended multi-branch pilot synchronization, subject to continued clinic collaboration and institutional research approval.

### Technical Justification
Directly reconciles the 4-to-6-month academic curriculum timeline with the 12-month development master plan (`DENTRA_12_Month_AI_Development_Master_Plan_v1.docx`), ensuring academic defense validity while retaining the commercial development vision.  
**Required Approval:** Research Adviser & Program Chair.

---

## 5. Scope and Limitation of the Study (Revision for Pages 21–23)

### Target Section
Manuscript Page 21 (last paragraph) through Page 23.

### Proposed Replacement Academic Text
> "The scope of the proposed system encompasses the design, development, and quality evaluation of DENTRA as a web-based, multi-role dental practice management platform. The platform provides role-governed functionality for five user groups: System Administrators, Clinic Administrators, Licensed Dentists, Reception and Administrative Personnel, and Authenticated Patients.
> 
> **System Scope Boundaries & Delimitations:**
> 1. **Core Practice Management:** Includes patient directory management, AES-256-GCM encryption of sensitive medical alerts, multi-chair queue tracking, dentist workforce scheduling, 52-tooth FDI odontograms, auto-saving and cryptographically signed SOAP progress notes, itemized invoicing, installment package tracking, and follow-up recall coordination.
> 2. **Patient Aesthetic Education & Illustrative Preview:** Within the Patient Self-Service Portal, patients may explore general, dentist-approved cosmetic dental procedures (such as orthodontic braces, clear aligners, composite veneers, and whitening) and interact with a two-dimensional (2D) illustrative photo overlay tool to preview bracket styles and colors.
> 3. **Clinic Financial Workflows:** DENTRA supports the manual recording, balance deduction, and reconciliation of onsite credit and debit card transactions processed through the clinic's standalone Maya payment terminal by capturing transaction reference numbers. Direct hardware API integration with the physical Maya terminal is not within the current system scope.
> 4. **Progressive Web Application (PWA) & Network Boundary:** The application provides installability onto compatible desktop and mobile home screens via modern web app manifests and service worker caching. However, DENTRA operates strictly as a centralized, online database system. Transactional clinical operations require an active network connection. If connectivity is lost, personnel adhere to documented manual paper contingency protocols until digital synchronization is re-established.
> 
> **Explicit Exclusions & Clinical Non-Goals:**
> To guarantee patient safety, regulatory compliance, and medical integrity:
> - DENTRA **strictly excludes automated clinical diagnosis, artificial-intelligence-based radiograph interpretation, automated caries/pathology detection, and autonomous treatment planning.**
> - The platform **excludes biomechanical orthodontic movement simulation, 3D anatomical tooth predictions, and automated clinical outcome guarantees.**
> - DENTRA excludes third-party health insurance claim adjudication (PhilHealth/HMO API integration), staff payroll processing, and complex supply-chain inventory procurement.
> - **All clinical diagnostic and treatment decisions remain exclusively the legal and professional responsibility of licensed dental practitioners.** The system operates solely as an administrative, clinical documentation, and patient communication support tool."

### Technical Justification
Provides unyielding protection against regulatory overreach (Philippine FDA Medical Device Software regulations) and guarantees that evaluators understand the strict non-diagnostic boundary of DENTRA's features.  
**Required Approval:** Lead Dentist & Research Adviser.

---

## 6. Conceptual Framework — IPO Model (Revision for Pages 24–26)

### Target Section
Manuscript Pages 24–26, Section "Input" and Figure 2.

### Proposed Replacement Academic Text
> **Input Component Modification:**
> The input component of the Input–Process–Output (IPO) model consists of three foundational categories:
> 
> 1. **Knowledge Requirements:** Dental practice management workflows, patient health privacy standards under Republic Act No. 10173, clinic operational observation data, National Privacy Commission (NPC) Advisory 2024-04 guidelines for AI processing, ISO/IEC 25010:2023 software quality standards, and dentist-approved cosmetic procedure literature.
> 2. **Software Requirements (Runtime Application Stack):**  
>    - Backend: PHP 8.2, Laravel 12.x, MySQL 8.4, and Redis 7.x;  
>    - Frontend & UI: React 19.x, TypeScript 5.9, Vite 7.x, Tailwind CSS 4.x, and Inertia.js;  
>    - Communication Protocols: HTTPS/TLS 1.3, Server-Sent Events (SSE), and RESTful JSON APIs; and  
>    - External Service Gateways: SMTP/Transactional Email Gateway and external Pretrained Language Model API (for catalog-constrained patient education).  
>    *(Note: Antigravity is utilized as an AI-assisted agentic software development and auditing toolchain by the researchers during the implementation process, and is documented under the Development Methodology rather than as a runtime application software requirement.)*
> 3. **Hardware Requirements:** Development computers (64-bit multi-core processors, 16 GB RAM, 256 GB SSD), clinic desktop workstations (dual-core processor, 8 GB RAM), client mobile devices (Android 12+ / iOS 16+), and staging/production Linux server infrastructure (4 vCPUs, 8 GB RAM, 100 GB SSD).

### Technical Justification
Removes the architectural error of classifying "Antigravity" as a runtime software dependency of DENTRA, synchronizes all software versions with the true codebase lockfiles, and includes the external LLM API under external gateways.  
**Required Approval:** Technical Lead & Research Adviser.

---

## 7. Definition of Terms (Additions for Pages 30–36)

Add the following operational definitions alphabetically to Chapter 1:

> **AI-Assisted Educational Assistant.** A software component within the Patient Self-Service Portal that utilizes a pretrained language model, constrained strictly to a dentist-approved procedure catalog via retrieval-augmented rules, to provide general explanations of cosmetic dental procedures, address common inquiries, and guide patients toward in-person consultations without offering clinical diagnoses.
> 
> **Data Minimization.** A privacy engineering principle under Republic Act No. 10173 ensuring that only the specific personal data strictly necessary for clinic coordination and cosmetic preview rendering is collected, processed, and retained, excluding sensitive patient health information from external third-party API payloads.
> 
> **Illustrative Visual Preview.** A synthetic, two-dimensional graphic depiction of dental brackets, colors, or cosmetic appearance generated on a patient photograph for educational visualization purposes, explicitly distinguished from a clinically accurate prediction of biological tooth movement.
> 
> **Non-Diagnostic Informational Aid.** A software feature designed to facilitate patient understanding and clinic communication that is legally and operationally restricted from detecting diseases, analyzing radiographs, formulating treatment plans, or replacing in-person clinical examinations by a licensed dentist.
> 
> **Virtual Smile Studio.** An interactive client-side graphic preview tool within DENTRA that enables authenticated patients to upload a smile photograph and manually adjust simulated cosmetic orthodontic bracket overlays and elastic colors to support consultation discussions.

### Technical Justification
Equips the manuscript with rigorous, operationally defined terminology that establishes clear boundaries during defense cross-examination.  
**Required Approval:** Research Adviser & Lead Dentist.
