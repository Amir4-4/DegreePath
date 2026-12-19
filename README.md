# DegreePath — Academic Planning & Graduation Prediction System

**Alamein International University (AIU)** · Faculty of Computer Science & Engineering  
**Course:** CSE251 — Software Engineering

DegreePath is a full-stack academic degree planning and graduation prediction platform designed for university students, academic advisors, and administrators. It enables students to track degree completion, generate prerequisite-validated study plans, predict graduation timelines, and simulate hypothetical What-If scenarios while giving advisors and administrators dedicated workflows for plan review, academic alerts, curriculum management, and institutional reporting.

---

## Live Deployment & UI Prototype

- **Working Website:** [https://degreepath-aiu-production-52117473.up.railway.app/](https://degreepath-aiu-production-52117473.up.railway.app/)
- **Interactive UI Prototype (Public View Access):** [https://degreepath-aiu-production-52117473.up.railway.app/prototype/index.html](https://degreepath-aiu-production-52117473.up.railway.app/prototype/index.html)

---

## Key Features

### Student Portal
- **Academic Progress & Profile:** Track earned credits, cumulative GPA, completed courses, remaining degree/track requirements, and academic track selection.
- **Course Records & Curriculum Offerings:** Maintain completed course history and browse upcoming semester offerings, prerequisite chains, schedules, and available section seats.
- **Automatic Study Plan Generator:** Generate valid multi-semester study plans and alternative schedule variants respecting prerequisites, semester offerings, and credit-hour limits, then submit plans for advisor review.
- **Graduation Prediction & What-If Simulator:** Detect graduation delays with automated root-cause analysis and compare hypothetical scenarios (retaking courses, adjusting semester credit loads, adding electives, or switching tracks) against the current baseline without altering official records.

### Advisor Portal
- **Assigned Student Monitoring:** Monitor advisee progress, GPA, and graduation delay risk in one dashboard.
- **Study Plan Review:** Approve or reject submitted student study plans with structured feedback comments.
- **Academic Alerts & Notifications:** Issue targeted academic risk alerts delivered to student notification inboxes.

### Administrator Portal
- **Catalog & Prerequisite Graph Management:** Add/update courses and prerequisites with automatic circular-dependency prevention, manage degree program requirements, and configure section seat capacities.
- **Academic Rules, Semesters & User Management:** Configure credit-hour rules with conflict detection, manage academic calendar semesters, and administer user accounts with audit logging.
- **Institutional Reports & Database Inspector:** Generate cohort graduation and course-demand reports (with CSV/Excel and print/PDF export) and inspect live relational database tables.

---

## Architecture & Tech Stack

- **Frontend:** React 19, Vite, responsive custom CSS
- **Backend:** Node.js 24, Express 5 — modular 12-service architecture following SOLID design principles and dependency injection
- **Database:** SQLite (`node:sqlite`) with automatic schema initialization and seed data across relational data stores
- **UI Prototype:** Standalone 20-screen interactive clickable prototype (`/prototype/index.html`)
- **Deployment:** Docker (`node:24-alpine`) hosted on Railway

---

## Team Members & Git Branches

| Name | Git Branch |
|---|---|
| Amir Emil | `amir-emil` |
| Marwan Ahmed | `marwan-ahmed` |
| Michael Ayman | `michael-ayman` |
| Omar Hossam | `omar-hossam` |
| Menna Emad | `menna-emad` |
| Rokaya Elbanna | `rokaya-elbanna` |

---

## Demo Access

Use the following demo accounts to explore each portal on the live website:

| Role | Login Email |
|---|---|
| Student — Amir Emil | `amir.student@aiu.edu.eg` |
| Student — Sara Khaled | `sara.delayed@aiu.edu.eg` |
| Advisor — Dr. Tarek Mansour | `advisor@aiu.edu.eg` |
| Administrator — Rokaya Elbanna | `admin@aiu.edu.eg` |

**Demo Passwords:** Shared privately with authorized project reviewers and team members.

---

## Running Locally

**Prerequisite:** Node.js **v22.5+** or **v24+**

```bash
# 1. Install backend and frontend dependencies
npm run install:all

# 2. Build the production frontend bundle
npm run build

# 3. Run automated verification tests
npm test

# 4. Start the server on http://localhost:4000
npm start
```

- **Local Web Application:** `http://localhost:4000`
- **Local UI Prototype:** `http://localhost:4000/prototype/index.html`


