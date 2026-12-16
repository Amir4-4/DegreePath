const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = path.join(__dirname, '..', '..', 'data');
const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'degreepath.sqlite');

let dbInstance = null;

function hashPassword(password, salt) {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.pbkdf2Sync(password, s, 10000, 32, 'sha256').toString('hex');
  return { salt: s, hash };
}

function verifyPassword(password, salt, expectedHash) {
  const { hash } = hashPassword(password, salt);
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(expectedHash, 'hex'));
}

function getDb() {
  if (dbInstance) return dbInstance;
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);
  seedIfEmpty(db);
  ensureCatalogOfferingsIntegrity(db);
  dbInstance = db;
  return db;
}

function initSchema(db) {
  db.exec(`
    -- D1: Auth DB (SS-01 Authentication Service)
    CREATE TABLE IF NOT EXISTS d1_users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('STUDENT', 'ADVISOR', 'ADMINISTRATOR')),
      active INTEGER NOT NULL DEFAULT 1,
      failed_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS d1_sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES d1_users(id)
    );

    -- D2: Student DB (SS-02 Student Service — Amir Emil)
    CREATE TABLE IF NOT EXISTS d2_student_profiles (
      student_id TEXT PRIMARY KEY,
      user_id TEXT UNIQUE NOT NULL,
      university_id TEXT NOT NULL,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT DEFAULT '',
      program_id TEXT NOT NULL,
      track TEXT NOT NULL,
      level INTEGER NOT NULL DEFAULT 2,
      expected_grad_semester TEXT NOT NULL,
      advisor_id TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS d2_course_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id TEXT NOT NULL,
      course_code TEXT NOT NULL,
      semester TEXT NOT NULL,
      grade TEXT NOT NULL,
      credits INTEGER NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(student_id, course_code)
    );

    -- D3: Catalog DB (SS-03 Catalog Service — Marwan Ahmed)
    CREATE TABLE IF NOT EXISTS d3_courses (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      credits INTEGER NOT NULL,
      department TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS d3_prerequisites (
      course_code TEXT NOT NULL,
      required_code TEXT NOT NULL,
      PRIMARY KEY (course_code, required_code)
    );

    -- D4: Requirements DB (SS-04 Requirements Service — Marwan Ahmed)
    CREATE TABLE IF NOT EXISTS d4_programs (
      program_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      total_credits INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS d4_program_requirements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      program_id TEXT NOT NULL,
      course_code TEXT NOT NULL,
      req_type TEXT NOT NULL CHECK(req_type IN ('REQUIRED', 'ELECTIVE')),
      track TEXT DEFAULT 'ALL',
      UNIQUE(program_id, course_code, track)
    );

    CREATE TABLE IF NOT EXISTS d4_offerings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      course_code TEXT NOT NULL,
      semester_id TEXT NOT NULL,
      UNIQUE(course_code, semester_id)
    );

    CREATE TABLE IF NOT EXISTS d4_sections (
      section_id TEXT PRIMARY KEY,
      course_code TEXT NOT NULL,
      semester_id TEXT NOT NULL,
      section_num TEXT NOT NULL,
      schedule TEXT NOT NULL,
      instructor TEXT NOT NULL,
      capacity INTEGER NOT NULL,
      enrolled INTEGER NOT NULL DEFAULT 0
    );

    -- D5: Plan DB (SS-06 Plan Validation Service — Michael Ayman)
    CREATE TABLE IF NOT EXISTS d5_study_plans (
      plan_id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL,
      name TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED')),
      total_credits INTEGER NOT NULL,
      semesters_json TEXT NOT NULL,
      rejection_reason TEXT DEFAULT '',
      reviewed_by TEXT DEFAULT '',
      reviewed_at TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    -- D6: Prediction DB (SS-07 Graduation Service — Omar Hossam)
    CREATE TABLE IF NOT EXISTS d6_predictions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id TEXT NOT NULL,
      expected_semester TEXT NOT NULL,
      predicted_semester TEXT NOT NULL,
      remaining_semesters INTEGER NOT NULL,
      delayed INTEGER NOT NULL DEFAULT 0,
      delay_semesters INTEGER NOT NULL DEFAULT 0,
      roadmap_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS d6_delay_reasons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id TEXT NOT NULL,
      category TEXT NOT NULL,
      explanation TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    -- D7: Scenario DB (SS-08 Scenario Service — Omar Hossam)
    CREATE TABLE IF NOT EXISTS d7_scenarios (
      scenario_id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL,
      name TEXT NOT NULL,
      change_type TEXT NOT NULL,
      input_json TEXT NOT NULL,
      baseline_semester TEXT NOT NULL,
      projected_semester TEXT NOT NULL,
      remaining_semesters INTEGER NOT NULL,
      avg_credits_per_sem REAL NOT NULL,
      roadmap_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    -- D8: Advising DB (SS-09 Advising Service — Menna Emad)
    CREATE TABLE IF NOT EXISTS d8_plan_decisions (
      decision_id TEXT PRIMARY KEY,
      plan_id TEXT NOT NULL,
      advisor_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      decision TEXT NOT NULL CHECK(decision IN ('APPROVED', 'REJECTED')),
      reason TEXT DEFAULT '',
      decided_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS d8_plan_feedback (
      feedback_id TEXT PRIMARY KEY,
      plan_id TEXT NOT NULL,
      advisor_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      comment TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    -- D9: Notification DB (SS-10 Notification Service — Menna Emad)
    CREATE TABLE IF NOT EXISTS d9_alerts (
      alert_id TEXT PRIMARY KEY,
      advisor_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      category TEXT NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('OPEN', 'ACKNOWLEDGED', 'RESOLVED')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS d9_notifications (
      notification_id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL,
      notif_type TEXT NOT NULL,
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      recipient_email TEXT NOT NULL,
      delivery_status TEXT NOT NULL CHECK(delivery_status IN ('DELIVERED', 'FAILED_RETRY')),
      unread INTEGER NOT NULL DEFAULT 1,
      sent_at TEXT NOT NULL
    );

    -- D10: Admin DB (SS-11 Admin Service — Rokaya Elbanna)
    CREATE TABLE IF NOT EXISTS d10_academic_rules (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      rule_type TEXT NOT NULL CHECK(rule_type IN ('MIN_CREDITS', 'MAX_CREDITS', 'GPA_LOAD')),
      numeric_value REAL NOT NULL,
      secondary_value REAL DEFAULT 0,
      description TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS d10_semesters (
      semester_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      term_order INTEGER NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      reg_opens TEXT NOT NULL,
      reg_closes TEXT NOT NULL,
      is_current INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS d10_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_id TEXT NOT NULL,
      action TEXT NOT NULL,
      target_id TEXT NOT NULL,
      timestamp TEXT NOT NULL
    );

    -- D11: Report DB (SS-12 Reporting Service — Rokaya Elbanna)
    CREATE TABLE IF NOT EXISTS d11_generated_reports (
      report_id TEXT PRIMARY KEY,
      report_type TEXT NOT NULL,
      filters_json TEXT NOT NULL,
      summary_json TEXT NOT NULL,
      generated_by TEXT NOT NULL,
      generated_at TEXT NOT NULL
    );
  `);
}

function seedIfEmpty(db) {
  const count = db.prepare('SELECT COUNT(*) AS c FROM d1_users').get().c;
  if (count > 0) return;

  const now = '2026-12-16T10:00:00Z';
  const pw = hashPassword('Password123!');

  // 1. Seed D1 Users (Students, Advisor, Admin)
  const insertUser = db.prepare(`
    INSERT INTO d1_users (id, email, name, password_salt, password_hash, role, active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 1, ?)
  `);
  insertUser.run('USR-STU-01', 'amir.student@aiu.edu.eg', 'Amir Emil', pw.salt, pw.hash, 'STUDENT', now);
  insertUser.run('USR-STU-02', 'sara.delayed@aiu.edu.eg', 'Sara Khaled', pw.salt, pw.hash, 'STUDENT', now);
  insertUser.run('USR-ADV-01', 'advisor@aiu.edu.eg', 'Dr. Tarek Mansour', pw.salt, pw.hash, 'ADVISOR', now);
  insertUser.run('USR-ADM-01', 'admin@aiu.edu.eg', 'Rokaya Elbanna (Admin)', pw.salt, pw.hash, 'ADMINISTRATOR', now);

  // 2. Seed D10 Semesters & Academic Rules
  const insertSem = db.prepare(`
    INSERT INTO d10_semesters (semester_id, name, term_order, start_date, end_date, reg_opens, reg_closes, is_current)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertSem.run('Fall-2025',   'Fall 2025',   1, '2025-09-20', '2026-01-15', '2025-09-01', '2025-09-19', 0);
  insertSem.run('Spring-2026', 'Spring 2026', 2, '2026-02-14', '2026-06-10', '2026-02-01', '2026-02-13', 0);
  insertSem.run('Fall-2026',   'Fall 2026',   3, '2026-09-20', '2027-01-15', '2026-09-01', '2026-09-19', 1);
  insertSem.run('Spring-2027', 'Spring 2027', 4, '2027-02-14', '2027-06-10', '2027-02-01', '2027-02-13', 0);
  insertSem.run('Fall-2027',   'Fall 2027',   5, '2027-09-20', '2028-01-15', '2027-09-01', '2027-09-19', 0);
  insertSem.run('Spring-2028', 'Spring 2028', 6, '2028-02-14', '2028-06-10', '2028-02-01', '2028-02-13', 0);
  insertSem.run('Fall-2028',   'Fall 2028',   7, '2028-09-20', '2029-01-15', '2028-09-01', '2028-09-19', 0);
  insertSem.run('Spring-2029', 'Spring 2029', 8, '2029-02-14', '2029-06-10', '2029-02-01', '2029-02-13', 0);

  const insertRule = db.prepare(`
    INSERT INTO d10_academic_rules (code, name, rule_type, numeric_value, secondary_value, description, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  insertRule.run('MIN_CREDITS', 'Minimum Semester Load', 'MIN_CREDITS', 9, 0, 'Minimum credit hours required for a regular full-time semester (final semester exempt).', now);
  insertRule.run('MAX_CREDITS', 'Maximum Semester Load', 'MAX_CREDITS', 18, 0, 'Maximum credit hours allowed in any single regular semester.', now);
  insertRule.run('PROBATION_GPA_CAP', 'Academic Probation Credit Cap', 'GPA_LOAD', 2.0, 12, 'Students with cumulative GPA below 2.0 are capped at 12 credit hours per semester.', now);

  // 3. Seed D3 Catalog Courses & Prerequisites (15 Core + Track Courses = 45 credits total)
  const courses = [
    ['CSE101', 'Structured Programming',          'Fundamentals of C/Python programming and problem solving', 3, 'CSE'],
    ['MAT101', 'Calculus & Linear Algebra',       'Differential calculus, matrices, and vector spaces',       3, 'MAT'],
    ['CSE102', 'Object-Oriented Programming',     'Encapsulation, inheritance, polymorphism, and SOLID basics',3, 'CSE'],
    ['MAT102', 'Probability & Statistics',        'Random variables, distributions, and statistical inference',3, 'MAT'],
    ['CSE201', 'Data Structures',                 'Trees, graphs, hashing, stacks, and queues',               3, 'CSE'],
    ['CSE211', 'Database Systems',                'Relational algebra, SQL, normalization, and transactions', 3, 'CSE'],
    ['CSE251', 'Software Engineering',            'Requirements, architecture, SOLID, DFDs, and Scrum',       3, 'CSE'],
    ['CSE261', 'Operating Systems',               'Processes, threads, scheduling, and memory management',    3, 'CSE'],
    ['CSE301', 'Design & Analysis of Algorithms', 'Dynamic programming, greedy algorithms, and NP-completeness', 3, 'CSE'],
    ['CSE305', 'Artificial Intelligence',         'Search, knowledge representation, and intelligent agents', 3, 'CSE'],
    ['CSE321', 'Computer Networks',               'TCP/IP protocol suite, routing, and network security',     3, 'CSE'],
    ['CSE341', 'Web & Distributed Systems',       'Microservices, REST APIs, and scalable web architectures', 3, 'CSE'],
    ['CSE361', 'Machine Learning',                'Supervised and unsupervised learning, neural networks',    3, 'CSE'],
    ['CSE401', 'Senior Graduation Project I',     'System specification, architecture design, and prototype', 3, 'CSE'],
    ['CSE402', 'Senior Graduation Project II',    'Full implementation, verification, and thesis defense',    3, 'CSE'],
    ['CSE375', 'Cloud Security & DevSecOps',      'Container security, IAM, and CI/CD pipelines',             3, 'CSE'],
    ['CSE380', 'Mobile Application Engineering',  'Cross-platform mobile architecture and offline sync',      3, 'CSE'],
    ['CSE415', 'Deep Learning Architectures',     'Transformers, CNNs, and representation learning',          3, 'CSE']
  ];
  const insCourse = db.prepare('INSERT INTO d3_courses (code, name, description, credits, department) VALUES (?, ?, ?, ?, ?)');
  for (const c of courses) insCourse.run(...c);

  const prereqs = [
    ['CSE102', 'CSE101'],
    ['MAT102', 'MAT101'],
    ['CSE201', 'CSE102'],
    ['CSE211', 'CSE102'],
    ['CSE251', 'CSE102'],
    ['CSE261', 'CSE201'],
    ['CSE301', 'CSE201'],
    ['CSE305', 'CSE201'],
    ['CSE305', 'MAT102'],
    ['CSE321', 'CSE261'],
    ['CSE341', 'CSE211'],
    ['CSE341', 'CSE251'],
    ['CSE361', 'CSE305'],
    ['CSE375', 'CSE261'],
    ['CSE380', 'CSE251'],
    ['CSE415', 'CSE361'],
    ['CSE401', 'CSE251'],
    ['CSE401', 'CSE301'],
    ['CSE402', 'CSE401']
  ];
  const insPrereq = db.prepare('INSERT INTO d3_prerequisites (course_code, required_code) VALUES (?, ?)');
  for (const p of prereqs) insPrereq.run(...p);

  // 4. Seed D4 Degree Program, Requirements, Offerings & Sections
  db.prepare('INSERT INTO d4_programs (program_id, name, total_credits) VALUES (?, ?, ?)').run(
    'CSE-BSC', 'B.Sc. in Computer Science & Engineering', 42
  );

  // 13 Required courses (39 credits) + Track Electives (pick 1 = 3 credits -> 42 total credits)
  const reqs = [
    ['CSE-BSC', 'CSE101', 'REQUIRED', 'ALL'],
    ['CSE-BSC', 'MAT101', 'REQUIRED', 'ALL'],
    ['CSE-BSC', 'CSE102', 'REQUIRED', 'ALL'],
    ['CSE-BSC', 'MAT102', 'REQUIRED', 'ALL'],
    ['CSE-BSC', 'CSE201', 'REQUIRED', 'ALL'],
    ['CSE-BSC', 'CSE211', 'REQUIRED', 'ALL'],
    ['CSE-BSC', 'CSE251', 'REQUIRED', 'ALL'],
    ['CSE-BSC', 'CSE261', 'REQUIRED', 'ALL'],
    ['CSE-BSC', 'CSE301', 'REQUIRED', 'ALL'],
    ['CSE-BSC', 'CSE305', 'REQUIRED', 'ALL'],
    ['CSE-BSC', 'CSE321', 'REQUIRED', 'ALL'],
    ['CSE-BSC', 'CSE401', 'REQUIRED', 'ALL'],
    ['CSE-BSC', 'CSE402', 'REQUIRED', 'ALL'],
    ['CSE-BSC', 'CSE341', 'ELECTIVE', 'Software Systems'],
    ['CSE-BSC', 'CSE361', 'ELECTIVE', 'AI & Data Science']
  ];
  const insReq = db.prepare('INSERT INTO d4_program_requirements (program_id, course_code, req_type, track) VALUES (?, ?, ?, ?)');
  for (const r of reqs) insReq.run(...r);

  const futureTerms = ['Spring-2027', 'Fall-2027', 'Spring-2028', 'Fall-2028', 'Spring-2029'];
  const insOff = db.prepare('INSERT INTO d4_offerings (course_code, semester_id) VALUES (?, ?)');
  const insSec = db.prepare(`
    INSERT INTO d4_sections (section_id, course_code, semester_id, section_num, schedule, instructor, capacity, enrolled)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const activeCourseCodes = courses.map(c => c[0]);
  const schedules = ['Sun/Tue 09:00-10:30', 'Sun/Tue 11:00-12:30', 'Mon/Wed 10:00-11:30', 'Mon/Wed 13:00-14:30'];
  const profs = ['Dr. Tarek Mansour', 'Dr. Heba Saleh', 'Dr. Karim Nabil', 'Dr. Nadia Fouad'];

  futureTerms.forEach(term => {
    activeCourseCodes.forEach((code, idx) => {
      insOff.run(code, term);
      if (term === 'Spring-2027' || term === 'Fall-2027') {
        insSec.run(
          `${code}-${term}-S1`,
          code,
          term,
          '01',
          schedules[idx % schedules.length],
          profs[idx % profs.length],
          40,
          12 + (idx % 18)
        );
      }
    });
  });

  // 5. Seed D2 Student Profiles & Academic Records
  const insProf = db.prepare(`
    INSERT INTO d2_student_profiles (student_id, user_id, university_id, name, email, phone, program_id, track, level, expected_grad_semester, advisor_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insProf.run('STU-01', 'USR-STU-01', '24100316', 'Amir Emil',   'amir.student@aiu.edu.eg', '+20 100 555 2410', 'CSE-BSC', 'Software Systems',  2, 'Spring-2028', 'USR-ADV-01');
  insProf.run('STU-02', 'USR-STU-02', '24100999', 'Sara Khaled', 'sara.delayed@aiu.edu.eg', '+20 111 444 9090', 'CSE-BSC', 'AI & Data Science', 2, 'Spring-2028', 'USR-ADV-01');

  const insRec = db.prepare(`
    INSERT INTO d2_course_records (student_id, course_code, semester, grade, credits, updated_at)
    VALUES (?, ?, ?, ?, 3, ?)
  `);
  // Amir Emil: 7 completed passed courses (21 of 42 credits = 50% done -> graduates on track in Spring-2028!)
  const amirRecs = [
    ['STU-01', 'CSE101', 'Fall-2025',   'A'],
    ['STU-01', 'MAT101', 'Fall-2025',   'A-'],
    ['STU-01', 'CSE102', 'Spring-2026', 'A'],
    ['STU-01', 'MAT102', 'Spring-2026', 'B+'],
    ['STU-01', 'CSE201', 'Fall-2026',   'A-'],
    ['STU-01', 'CSE211', 'Fall-2026',   'B+'],
    ['STU-01', 'CSE251', 'Fall-2026',   'A']
  ];
  for (const r of amirRecs) insRec.run(...r, now);

  // Sara Khaled: 4 passed + 1 FAILED ('F' in CSE201 Data Structures -> blocks CSE261, CSE301, CSE305 -> delayed to Fall-2028!)
  const saraRecs = [
    ['STU-02', 'CSE101', 'Fall-2025',   'B'],
    ['STU-02', 'MAT101', 'Fall-2025',   'C+'],
    ['STU-02', 'CSE102', 'Spring-2026', 'B-'],
    ['STU-02', 'MAT102', 'Spring-2026', 'C'],
    ['STU-02', 'CSE201', 'Fall-2026',   'F']
  ];
  for (const r of saraRecs) insRec.run(...r, now);

  // 6. Seed D5 Study Plans (1 DRAFT for Amir, 1 SUBMITTED for Sara ready for Advisor review!)
  const insPlan = db.prepare(`
    INSERT INTO d5_study_plans (plan_id, student_id, name, status, total_credits, semesters_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  insPlan.run(
    'PLN-1001',
    'STU-01',
    'Amir — Standard Graduation Plan',
    'DRAFT',
    21,
    JSON.stringify([
      { semesterId: 'Spring-2027', courses: ['CSE261', 'CSE301', 'CSE305', 'CSE341'], credits: 12 },
      { semesterId: 'Fall-2027',   courses: ['CSE321', 'CSE401'], credits: 6 },
      { semesterId: 'Spring-2028', courses: ['CSE402'], credits: 3 }
    ]),
    now
  );
  insPlan.run(
    'PLN-1002',
    'STU-02',
    'Sara — Recovery Study Plan (Submitted)',
    'SUBMITTED',
    30,
    JSON.stringify([
      { semesterId: 'Spring-2027', courses: ['CSE201', 'CSE211', 'CSE251'], credits: 9 },
      { semesterId: 'Fall-2027',   courses: ['CSE261', 'CSE301', 'CSE305'], credits: 9 },
      { semesterId: 'Spring-2028', courses: ['CSE321', 'CSE361', 'CSE401'], credits: 9 },
      { semesterId: 'Fall-2028',   courses: ['CSE402'], credits: 3 }
    ]),
    now
  );

  // 7. Seed D9 Initial Alert & Notification for Sara
  db.prepare(`
    INSERT INTO d9_alerts (alert_id, advisor_id, student_id, category, reason, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'OPEN', ?, ?)
  `).run(
    'ALT-501',
    'USR-ADV-01',
    'STU-02',
    'DELAY_RISK',
    'Failed CSE201 (Data Structures), blocking CSE301 and Senior Project chain by +1 semester.',
    now,
    now
  );

  db.prepare(`
    INSERT INTO d9_notifications (notification_id, student_id, notif_type, subject, body, recipient_email, delivery_status, unread, sent_at)
    VALUES (?, ?, ?, ?, ?, ?, 'DELIVERED', 1, ?)
  `).run(
    'NTF-901',
    'STU-02',
    'ACADEMIC_ALERT',
    '[DegreePath Alert] Academic Delay Risk Detected',
    'Your advisor Dr. Tarek Mansour issued an academic alert: Failed CSE201 (Data Structures), blocking CSE301 and Senior Project chain by +1 semester.',
    'sara.delayed@aiu.edu.eg',
    now
  );
}

/**
 * Ensures existing SQLite databases on disk also have elective courses, prerequisites,
 * and future semester offerings populated so ADD_COURSE works on pre-existing DB files.
 */
function ensureCatalogOfferingsIntegrity(db) {
  const extraCourses = [
    ['CSE375', 'Cloud Security & DevSecOps',     'Container security, IAM, and CI/CD pipelines',        3, 'CSE'],
    ['CSE380', 'Mobile Application Engineering', 'Cross-platform mobile architecture and offline sync', 3, 'CSE'],
    ['CSE415', 'Deep Learning Architectures',    'Transformers, CNNs, and representation learning',     3, 'CSE']
  ];
  const insCourse = db.prepare('INSERT OR IGNORE INTO d3_courses (code, name, description, credits, department) VALUES (?, ?, ?, ?, ?)');
  for (const c of extraCourses) insCourse.run(...c);

  const extraPrereqs = [
    ['CSE375', 'CSE261'],
    ['CSE380', 'CSE251'],
    ['CSE415', 'CSE361']
  ];
  const insPrereq = db.prepare('INSERT OR IGNORE INTO d3_prerequisites (course_code, required_code) VALUES (?, ?)');
  for (const p of extraPrereqs) insPrereq.run(...p);

  const futureTerms = db.prepare('SELECT semester_id FROM d10_semesters WHERE term_order > 3').all().map(r => r.semester_id);
  const insOff = db.prepare('INSERT OR IGNORE INTO d4_offerings (course_code, semester_id) VALUES (?, ?)');
  for (const term of futureTerms) {
    for (const [code] of extraCourses) {
      insOff.run(code, term);
    }
  }
}

module.exports = { getDb, hashPassword, verifyPassword, DB_PATH };
