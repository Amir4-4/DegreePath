const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');

const { getDb, DB_PATH } = require('./db/database');
const { AuthManager } = require('./services/ss01_auth');
const { StudentDB, ProfileManager, RecordManager, ProgressManager } = require('./services/ss02_student');
const { CatalogDB, CatalogBrowseManager, CourseManager, PrerequisiteManager, RequirementsManager } = require('./services/ss03_04_catalog_requirements');
const { EligibilityManager, ScheduleManager, VariantManager, PlanValidationManager } = require('./services/ss05_06_planning');
const { PredictionDB, SimulationManager, PredictionManager, DelayManager, ScenarioManager } = require('./services/ss07_08_graduation_scenario');
const { ExternalNotificationGateway, NotificationDB, DispatchManager, AlertManager, InboxManager, AdvisingManager } = require('./services/ss09_10_advising_notification');
const { AdminDB, AccountAdminManager, RuleManager, SemesterManager, ReportingManager } = require('./services/ss11_12_admin_reporting');

// ==================== Wire All 12 PM2 Services via Dependency Injection ====================
const db = getDb();

// Repositories & External Gateways
const studentDB = new StudentDB(db);
const catalogDB = new CatalogDB(db);
const predictionDB = new PredictionDB(db);
const notifDB = new NotificationDB(db);
const adminDB = new AdminDB(db);
const emailGateway = new ExternalNotificationGateway();

// SS-01 Authentication
const authManager = new AuthManager(db);

// SS-11 Admin Service
const accountAdminManager = new AccountAdminManager(authManager, adminDB);
const ruleManager = new RuleManager(authManager, adminDB);
const semesterManager = new SemesterManager(authManager, adminDB);

// SS-03 Catalog & SS-04 Requirements
const catalogBrowseManager = new CatalogBrowseManager(catalogDB);
const requirementsManager = new RequirementsManager(db, catalogBrowseManager, semesterManager);
const courseManager = new CourseManager(requirementsManager, catalogDB);
const prereqManager = new PrerequisiteManager(catalogBrowseManager, catalogDB);

// SS-02 Student Service
const profileManager = new ProfileManager(requirementsManager, studentDB);
const recordManager = new RecordManager(authManager, catalogBrowseManager, studentDB);
const progressManager = new ProgressManager(recordManager, requirementsManager, studentDB);

// SS-05 Plan Generation & SS-06 Plan Validation
const eligibilityManager = new EligibilityManager(recordManager, profileManager, catalogBrowseManager, requirementsManager);
const scheduleManager = new ScheduleManager(eligibilityManager, catalogBrowseManager, prereqManager, requirementsManager, ruleManager, semesterManager);
const variantManager = new VariantManager(scheduleManager, ruleManager);
const planValidationManager = new PlanValidationManager(db, catalogBrowseManager, prereqManager, ruleManager, recordManager, variantManager);

// SS-07 Graduation & SS-08 Scenario
const simulationManager = new SimulationManager(prereqManager, requirementsManager, ruleManager, semesterManager, catalogBrowseManager);
const predictionManager = new PredictionManager(simulationManager, profileManager, recordManager, planValidationManager, semesterManager, predictionDB);
const delayManager = new DelayManager(predictionManager, recordManager, catalogDB, predictionDB);
const scenarioManager = new ScenarioManager(db, predictionManager, ruleManager, catalogBrowseManager, semesterManager);

// SS-10 Notification & SS-09 Advising
const dispatchManager = new DispatchManager(profileManager, emailGateway, notifDB);
const alertManager = new AlertManager(profileManager, dispatchManager, notifDB);
const inboxManager = new InboxManager(notifDB);
const advisingManager = new AdvisingManager(db, authManager, profileManager, progressManager, planValidationManager, delayManager, dispatchManager);

// SS-12 Reporting
const reportingManager = new ReportingManager(db, authManager, profileManager, delayManager, requirementsManager);

// ==================== Express App & Portal Endpoints ====================
const app = express();
app.set('trust proxy', 1);
app.use(cors());
app.use(express.json());

function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : req.query.token;
  const user = authManager.getSessionUser(token);
  if (!user) return res.status(401).json({ error: 'Authentication required. Please log in.' });
  req.user = user;
  req.token = token;
  next();
}

const wrap = fn => async (req, res) => {
  try {
    const data = await fn(req, res);
    if (!res.headersSent) res.json(data);
  } catch (err) {
    res.status(400).json({ error: err.message || 'Operation failed' });
  }
};

// Health & Metadata (Used by Render healthCheckPath: /api/health)
app.get('/api/health', (_req, res) => {
  const row = db.prepare('SELECT 1 AS ok').get();
  res.json({
    status: row && row.ok === 1 ? 'ok' : 'degraded',
    service: 'DegreePath 12-Service Backend',
    database: 'sqlite-ready'
  });
});

// ---------- SS-01 Authentication Routes (FR-01) ----------
app.post('/api/auth/login', wrap(req => authManager.login(req.body.email, req.body.password)));
app.post('/api/auth/logout', requireAuth, wrap(req => ({ ok: authManager.logout(req.token) })));
app.get('/api/auth/me', requireAuth, wrap(req => ({ user: req.user })));
app.put('/api/auth/password', requireAuth, wrap(req => ({
  ok: authManager.changePassword(req.user.id, req.body.oldPassword, req.body.newPassword)
})));

// ---------- SS-02 Student Portal Routes (FR-02, FR-03, FR-04) ----------
app.get('/api/student/:studentId/profile', requireAuth, wrap(req => profileManager.getProfile(req.params.studentId)));
app.put('/api/student/:studentId/profile', requireAuth, wrap(req => profileManager.updateProfile(req.params.studentId, req.body)));
app.get('/api/student/:studentId/records', requireAuth, wrap(req => recordManager.getRecords(req.params.studentId)));
app.post('/api/student/:studentId/records', requireAuth, wrap(req =>
  recordManager.addCourseRecord(req.user, req.params.studentId, req.body.courseCode, req.body.semester, req.body.grade)
));
app.put('/api/student/:studentId/records/:code', requireAuth, wrap(req =>
  recordManager.updateGrade(req.user, req.params.studentId, req.params.code, req.body.grade)
));
app.get('/api/student/:studentId/progress', requireAuth, wrap(req => progressManager.getProgress(req.params.studentId)));

// ---------- SS-03 Catalog & SS-04 Requirements Routes (FR-05, FR-06, FR-07, FR-08) ----------
app.get('/api/catalog/courses', requireAuth, wrap(req => catalogBrowseManager.searchCourses(req.query.q || '')));
app.post('/api/catalog/courses', requireAuth, wrap(req => courseManager.addCourse(req.body)));
app.put('/api/catalog/courses/:code', requireAuth, wrap(req => courseManager.updateCourse(req.params.code, req.body)));
app.delete('/api/catalog/courses/:code', requireAuth, wrap(req => ({ ok: courseManager.removeCourse(req.params.code) })));
app.put('/api/catalog/courses/:code/prerequisites', requireAuth, wrap(req => ({
  code: req.params.code,
  prerequisites: prereqManager.setPrerequisites(req.params.code, req.body.prerequisites || [])
})));

app.get('/api/requirements/program/:programId', requireAuth, wrap(req => requirementsManager.getProgram(req.params.programId)));
app.put('/api/requirements/program/:programId', requireAuth, wrap(req =>
  requirementsManager.defineOrUpdateProgram(req.params.programId, req.body.name, req.body.totalCredits)
));
app.post('/api/requirements/program/:programId/courses', requireAuth, wrap(req =>
  requirementsManager.addOrUpdateRequirement(req.params.programId, req.body.courseCode, req.body.reqType, req.body.track)
));
app.delete('/api/requirements/program/:programId/courses/:code', requireAuth, wrap(req =>
  requirementsManager.removeRequirement(req.params.programId, req.params.code, req.query.track || 'ALL')
));
app.get('/api/requirements/offerings/:semesterId', requireAuth, wrap(req => requirementsManager.getOfferedCourses(req.params.semesterId)));
app.post('/api/requirements/sections', requireAuth, wrap(req => requirementsManager.saveSection(req.body)));
app.put('/api/requirements/sections/:sectionId/capacity', requireAuth, wrap(req =>
  requirementsManager.updateCapacity(req.params.sectionId, req.body.capacity)
));

// ---------- SS-05 Plan Generation & SS-06 Plan Validation Routes (FR-09..FR-12) ----------
app.post('/api/planning/generate', requireAuth, wrap(req => scheduleManager.generatePlan(req.body)));
app.get('/api/planning/alternatives/:studentId', requireAuth, wrap(req => planValidationManager.generateAlternatives(req.params.studentId)));
app.get('/api/planning/plans/:studentId', requireAuth, wrap(req => planValidationManager.getPlans(req.params.studentId)));
app.post('/api/planning/plans', requireAuth, wrap(req =>
  planValidationManager.save(req.body.studentId, req.body.name, req.body.semesters)
));
app.put('/api/planning/plans/:planId', requireAuth, wrap(req =>
  planValidationManager.update(req.params.planId, req.body.semesters, req.body.name)
));
app.delete('/api/planning/plans/:planId', requireAuth, wrap(req => ({ ok: planValidationManager.delete(req.params.planId) })));
app.post('/api/planning/plans/:planId/submit', requireAuth, wrap(req => planValidationManager.submitForReview(req.params.planId)));

// ---------- SS-07 Graduation & SS-08 What-if Scenario Routes (FR-13..FR-16) ----------
app.get('/api/graduation/:studentId', requireAuth, wrap(req => delayManager.detect(req.params.studentId)));
app.post('/api/scenarios/run', requireAuth, wrap(req => scenarioManager.run(req.body.studentId, req.body.input)));
app.post('/api/scenarios', requireAuth, wrap(req => scenarioManager.save(req.body.studentId, req.body.name, req.body.input)));
app.get('/api/scenarios/:studentId', requireAuth, wrap(req => scenarioManager.list(req.params.studentId)));
app.delete('/api/scenarios/:scenarioId', requireAuth, wrap(req => ({ ok: scenarioManager.delete(req.params.scenarioId) })));
app.post('/api/scenarios/compare', requireAuth, wrap(req =>
  scenarioManager.compare(req.body.studentId, req.body.scenarioIds, req.body.priority)
));

// ---------- SS-09 Advising & SS-10 Notification Routes (FR-17..FR-20) ----------
app.get('/api/advising/students', requireAuth, wrap(req => advisingManager.getAssignedStudentsWithMonitoring(req.user.id)));
app.get('/api/advising/plans', requireAuth, wrap(req => advisingManager.getPlansForReview(req.user.id)));
app.post('/api/advising/plans/:planId/approve', requireAuth, wrap(req => advisingManager.approvePlan(req.user.id, req.params.planId)));
app.post('/api/advising/plans/:planId/reject', requireAuth, wrap(req => advisingManager.rejectPlan(req.user.id, req.params.planId, req.body.reason)));
app.post('/api/advising/plans/:planId/feedback', requireAuth, wrap(req => advisingManager.addFeedback(req.user.id, req.params.planId, req.body.comment)));

app.get('/api/notifications/alerts', requireAuth, wrap(req => alertManager.getAlerts(req.user.id)));
app.post('/api/notifications/alerts', requireAuth, wrap(req =>
  alertManager.createAlert(req.user.id, req.body.studentId, req.body.category, req.body.reason)
));
app.put('/api/notifications/alerts/:alertId', requireAuth, wrap(req => ({
  ok: alertManager.updateStatus(req.params.alertId, req.body.status)
})));
app.post('/api/notifications/retry', requireAuth, wrap(() => dispatchManager.retryFailed()));
app.post('/api/notifications/gateway-toggle', requireAuth, wrap(req => {
  emailGateway.simulateFailure = !!req.body.simulateFailure;
  return { simulateFailure: emailGateway.simulateFailure };
}));
app.get('/api/notifications/inbox/:studentId', requireAuth, wrap(req => inboxManager.getNotifications(req.params.studentId)));
app.put('/api/notifications/inbox/:notificationId/read', requireAuth, wrap(req => ({
  ok: inboxManager.markAsRead(req.params.notificationId)
})));

// ---------- SS-11 Admin & SS-12 Reporting Routes (FR-21..FR-24) ----------
app.get('/api/admin/users', requireAuth, wrap(() => authManager.listAllUsers()));
app.get('/api/admin/students', requireAuth, wrap(() => profileManager.getAllStudents()));
app.post('/api/admin/users', requireAuth, wrap(req => ({ userId: accountAdminManager.createUser(req.user.id, req.body) })));
app.put('/api/admin/users/:userId/active', requireAuth, wrap(req => ({
  ok: accountAdminManager.deactivateUser(req.user.id, req.params.userId, !!req.body.active)
})));
app.put('/api/admin/users/:userId/role', requireAuth, wrap(req => ({
  ok: accountAdminManager.assignRole(req.user.id, req.params.userId, req.body.role)
})));

app.get('/api/admin/rules', requireAuth, wrap(() => ({
  rules: ruleManager.getRules(),
  limits: ruleManager.getCreditLimits(),
  audits: adminDB.findAudits()
})));
app.put('/api/admin/rules', requireAuth, wrap(req => ({ rules: ruleManager.saveRule(req.user.id, req.body) })));

app.get('/api/admin/semesters', requireAuth, wrap(() => ({
  currentSemester: semesterManager.getCurrentSemester(),
  semesters: semesterManager.getAllSemesters()
})));
app.post('/api/admin/semesters', requireAuth, wrap(req => ({
  semesters: semesterManager.createOrUpdateSemester(req.user.id, req.body)
})));

app.post('/api/reports/generate', requireAuth, wrap(req =>
  reportingManager.generate(req.user.id, req.body.reportType, req.body.filter || {})
));
app.get('/api/reports/:reportId/export.csv', requireAuth, (req, res) => {
  try {
    const csv = reportingManager.exportCsv(req.params.reportId);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="DegreePath_${req.params.reportId}.csv"`);
    res.send(csv);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Live Database Inspector endpoint (Shows D1..D11 live SQLite rows for the Demo Video!)
app.get('/api/db/inspect', requireAuth, wrap(req => {
  const tables = [
    { store: 'D1', table: 'd1_users',                label: 'Users (passwords salted/hashed)' },
    { store: 'D2', table: 'd2_student_profiles',     label: 'Student Profiles' },
    { store: 'D2', table: 'd2_course_records',       label: 'Academic Course Records' },
    { store: 'D3', table: 'd3_courses',              label: 'Course Catalog' },
    { store: 'D3', table: 'd3_prerequisites',        label: 'Prerequisite Graph Edges' },
    { store: 'D4', table: 'd4_program_requirements', label: 'Degree Program Requirements' },
    { store: 'D4', table: 'd4_sections',             label: 'Semester Sections' },
    { store: 'D5', table: 'd5_study_plans',          label: 'Saved & Submitted Study Plans' },
    { store: 'D6', table: 'd6_predictions',          label: 'Graduation Predictions' },
    { store: 'D7', table: 'd7_scenarios',            label: 'What-If Scenarios' },
    { store: 'D8', table: 'd8_plan_decisions',       label: 'Advisor Plan Decisions' },
    { store: 'D8', table: 'd8_plan_feedback',        label: 'Advisor Plan Feedback' },
    { store: 'D9', table: 'd9_alerts',               label: 'Academic Alerts' },
    { store: 'D9', table: 'd9_notifications',        label: 'Email Outbox & Student Inbox' },
    { store: 'D10',table: 'd10_academic_rules',      label: 'Academic Rules' },
    { store: 'D10',table: 'd10_semesters',           label: 'Academic Semesters' },
    { store: 'D10',table: 'd10_audit_logs',          label: 'Administrator Audit Logs' },
    { store: 'D11',table: 'd11_generated_reports',   label: 'Generated Academic Reports' }
  ];
  const selected = req.query.table || 'd2_course_records';
  const valid = tables.find(t => t.table === selected) || tables[2];
  let rows = db.prepare(`SELECT * FROM ${valid.table} LIMIT 50`).all();
  if (valid.table === 'd1_users') {
    rows = rows.map(r => ({
      id: r.id, email: r.email, name: r.name, role: r.role, active: r.active,
      password_hash_preview: r.password_hash.slice(0, 16) + '...'
    }));
  }
  const counts = {};
  for (const t of tables) {
    counts[t.table] = db.prepare(`SELECT COUNT(*) AS c FROM ${t.table}`).get().c;
  }
  return { dbPath: DB_PATH, tables, activeTable: valid.table, counts, rows };
}));

// Return JSON 404 for unknown /api routes instead of SPA index.html
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found' });
});

// ---------- Serve Static Clickable UI Prototype at /prototype AND Production Frontend ----------
const protoDir = path.join(__dirname, '..', '..', 'prototype');
if (fs.existsSync(protoDir)) {
  app.use('/prototype', express.static(protoDir));
}

const frontendDist = path.join(__dirname, '..', '..', 'frontend', 'dist');
if (fs.existsSync(frontendDist)) {
  app.use(express.static(frontendDist));
  app.use((req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/prototype')) return next();
    res.sendFile(path.join(frontendDist, 'index.html'));
  });
}

const PORT = Number(process.env.PORT) || 4000;
const HOST = process.env.HOST || '0.0.0.0';
if (require.main === module) {
  app.listen(PORT, HOST, () => {
    console.log(`DegreePath Backend listening on http://${HOST}:${PORT}`);
    console.log(`SQLite Database file: ${DB_PATH}`);
  });
}

module.exports = {
  app,
  services: {
    authManager, profileManager, recordManager, progressManager,
    catalogBrowseManager, courseManager, prereqManager, requirementsManager,
    eligibilityManager, scheduleManager, variantManager, planValidationManager,
    simulationManager, predictionManager, delayManager, scenarioManager,
    dispatchManager, alertManager, inboxManager, advisingManager,
    accountAdminManager, ruleManager, semesterManager, reportingManager
  }
};
