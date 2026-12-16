# DegreePath — An Academic Planning and Graduation Prediction System

**Alamein International University (AIU)** · Faculty of Computer Science & Engineering  
**Course:** CSE251 Software Engineering — Full Implementation (PM1 + PM2 Architecture)

---

## Team Members & Git Branches

| University ID | Name | Email | Git Branch | Subsystems & Features Implemented |
| :--- | :--- | :--- | :--- | :--- |
| **24100316** | **Amir Emil** | amir.robil.2025@aiu.edu.eg | `amir-emil` | **SS-01 Authentication** (`AuthManager`, salted PBKDF2-SHA256, lockout) & **SS-02 Student Service** (`ProfileManager`, `RecordManager`, `ProgressManager`, SOLID `IRecordRule`) + Login & Student Profile/Record/Progress UI |
| **24102132** | **Marwan Ahmed** | marwan.mohamed.2025@aiu.edu.eg | `marwan-ahmed` | **SS-03 Catalog Service** (`CourseManager`, `CatalogBrowseManager`, `PrerequisiteManager`, SOLID `IGraphRule` cycle detection) & **SS-04 Requirements Service** (degree programs, offerings, section capacities) |
| **24100610** | **Michael Ayman** | michael.bassily.2025@aiu.edu.eg | `michael-ayman` | **SS-05 Plan Generation Service** (`EligibilityManager`, `ScheduleManager`, `VariantManager`, SOLID `ISchedulingConstraint`) & **SS-06 Plan Validation Service** (credit-hour validation, plan editing, submission & alternatives) |
| **24100591** | **Omar Hossam** | omar.hossam.2025@aiu.edu.eg | `omar-hossam` | **SS-07 Graduation Service** (`SimulationManager`, `PredictionManager`, `DelayManager`, SOLID `IDelayRule`) & **SS-08 Scenario Service** (What-If retakes, track switches, side-by-side priority comparison) |
| **24100456** | **Menna Emad** | mennatullah.elmoniem.2025@aiu.edu.eg | `menna-emad` | **SS-09 Advising Service** (assigned student monitoring, read-only plan approval/rejection/feedback) & **SS-10 Notification Service** (`AlertManager`, `DispatchManager`, `InboxManager`, SOLID `IMessageTemplate`, retry gateway) |
| **24102560** | **Rokaya Elbanna** | rokaya.ibrahim.2025@aiu.edu.eg | `rokaya-elbanna` | **SS-11 Admin Service** (`AccountAdminManager`, `RuleManager`, `SemesterManager`, SOLID `IAcademicRule.conflictsWith()`) & **SS-12 Reporting Service** (Graduation & Course-Demand reports, CSV/Excel & PDF export, Live DB Inspector) |

---

## Architecture Mapping to PM1 & PM2 Diagrams

1. **Level 0 Context Boundaries:** `IStudentPortal` (`StudentPortal.jsx`), `IAdvisorPortal` (`AdvisorPortal.jsx`), `IAdminPortal` (`AdminPortal.jsx`), and `INotificationGateway` (`ExternalNotificationGateway`).
2. **Level 1 & Level 2 (12 Services & Lab 5 Managers):** Implemented in `backend/src/services/` with dependency injection in `backend/src/server.js`.
3. **Level 3 SOLID Class Diagrams:** Every PM2 SOLID interface/rule hierarchy (`IRecordRule`, `IGraphRule`, `ISchedulingConstraint`, `IDelayRule`, `IMessageTemplate`, `IAcademicRule`) is implemented as polymorphic classes.
4. **DFD Data Stores (`D1`–`D11`):** Persisted in real SQLite relational tables (`d1_users` through `d11_generated_reports` in `backend/data/degreepath.sqlite`), auto-created and seeded on first boot.
5. **Clickable UI Prototype:** Available standalone at `/prototype/index.html` (`prototype/index.html`) covering all 20 linked screens across every actor.

---

## Demo Accounts (Password for all: `Password123!`)

| Role | Email | Portal & Highlights |
| :--- | :--- | :--- |
| **Student (On Track)** | `amir.student@aiu.edu.eg` | `IStudentPortal` — 50% complete (21/42 credits), On-Track for `Spring-2028` |
| **Student (Delayed / At-Risk)** | `sara.delayed@aiu.edu.eg` | `IStudentPortal` — Failed `CSE201`, triggers 3 SOLID delay rules & What-If recovery |
| **Academic Advisor** | `advisor@aiu.edu.eg` | `IAdvisorPortal` — Monitors Amir & Sara, reviews submitted plans, issues alerts |
| **Administrator** | `admin@aiu.edu.eg` | `IAdminPortal` — Catalog, cycle detection, rules, semesters, CSV/PDF reports & Live DB |

---

## How to Run Locally

**Prerequisite:** Node.js **v22.5+** or **v24+** (uses Node's built-in native `node:sqlite` engine).

```bash
# 1. Install backend and frontend dependencies
npm run install:all

# 2. Build the React frontend bundle
npm run build

# 3. Start the full-stack server (serves App + API + Prototype on port 4000)
npm start
```

- **Working Web Application:** `http://localhost:4000`
- **Clickable UI Prototype:** `http://localhost:4000/prototype/index.html`
- **SQLite Database File:** `backend/data/degreepath.sqlite`

---

## Free Hosting Deployment (Render.com — 2 Clicks)

1. Push this repository (with all 6 member branches: `git push -u origin --all`) to a **public GitHub repository**.
2. Go to [Render.com](https://render.com) → **New +** → **Blueprint** (or **Web Service** → Docker) and select your GitHub repo (`render.yaml` & `Dockerfile` are pre-configured with `node:24-alpine`).
3. Once deployed, your two live links are:
   - **Working Website Link:** `https://<your-app>.onrender.com`
   - **UI Prototype Link (Public View Access):** `https://<your-app>.onrender.com/prototype/index.html`
