/**
 * SS-11 Admin Service & SS-12 Reporting Service
 * (Owner: Rokaya Elbanna — PM2 Section 1.4.6, 2.6, 3.4.6, 4.6)
 * Managers: AccountAdminManager, RuleManager, SemesterManager + ReportingManager
 * SOLID Hierarchy: IAcademicRule -> MinCreditRule, MaxCreditRule, GpaLoadRule
 */

// ==================== SOLID: IAcademicRule Implementations (OCP & LSP) ====================
class MinCreditRule {
  constructor(code, name, minHours, description) {
    this.code = code;
    this.name = name;
    this.ruleType = 'MIN_CREDITS';
    this.numericValue = Number(minHours);
    this.secondaryValue = 0;
    this.description = description;
  }
  getCode() { return this.code; }
  conflictsWith(other) {
    if (this.numericValue < 3 || this.numericValue > 24) {
      return `Minimum credit hours (${this.numericValue}) must be between 3 and 24`;
    }
    if (other.ruleType === 'MAX_CREDITS' && this.numericValue > other.numericValue) {
      return `Conflict with ${other.code} (${other.numericValue}): minimum credits (${this.numericValue}) cannot exceed maximum credits`;
    }
    return null;
  }
}

class MaxCreditRule {
  constructor(code, name, maxHours, description) {
    this.code = code;
    this.name = name;
    this.ruleType = 'MAX_CREDITS';
    this.numericValue = Number(maxHours);
    this.secondaryValue = 0;
    this.description = description;
  }
  getCode() { return this.code; }
  conflictsWith(other) {
    if (this.numericValue < 6 || this.numericValue > 27) {
      return `Maximum credit hours (${this.numericValue}) must be between 6 and 27`;
    }
    if (other.ruleType === 'MIN_CREDITS' && this.numericValue < other.numericValue) {
      return `Conflict with ${other.code} (${other.numericValue}): maximum credits (${this.numericValue}) cannot be less than minimum credits`;
    }
    if (other.ruleType === 'GPA_LOAD' && this.numericValue < other.secondaryValue) {
      return `Conflict with ${other.code}: regular maximum credits (${this.numericValue}) cannot be lower than probation credit cap (${other.secondaryValue})`;
    }
    return null;
  }
}

class GpaLoadRule {
  constructor(code, name, minGpa, capHours, description) {
    this.code = code;
    this.name = name;
    this.ruleType = 'GPA_LOAD';
    this.numericValue = Number(minGpa);
    this.secondaryValue = Number(capHours);
    this.description = description;
  }
  getCode() { return this.code; }
  conflictsWith(other) {
    if (this.numericValue <= 0 || this.numericValue > 4.0) {
      return `GPA threshold (${this.numericValue}) must be between 0.5 and 4.0`;
    }
    if (other.ruleType === 'MAX_CREDITS' && this.secondaryValue > other.numericValue) {
      return `Conflict with ${other.code} (${other.numericValue}): probation credit cap (${this.secondaryValue}) cannot exceed regular maximum credits`;
    }
    return null;
  }
}

function hydrateRuleObject(row) {
  if (row.rule_type === 'MIN_CREDITS') return new MinCreditRule(row.code, row.name, row.numeric_value, row.description);
  if (row.rule_type === 'MAX_CREDITS') return new MaxCreditRule(row.code, row.name, row.numeric_value, row.description);
  return new GpaLoadRule(row.code, row.name, row.numeric_value, row.secondary_value, row.description);
}

// ==================== AdminDB Repository (IAdminDB) ====================
class AdminDB {
  constructor(db) {
    this.db = db;
  }
  findAllRules() {
    return this.db.prepare('SELECT * FROM d10_academic_rules ORDER BY code ASC').all();
  }
  saveRule(ruleObj) {
    this.db.prepare(`
      INSERT INTO d10_academic_rules (code, name, rule_type, numeric_value, secondary_value, description, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(code) DO UPDATE SET
        name = excluded.name,
        rule_type = excluded.rule_type,
        numeric_value = excluded.numeric_value,
        secondary_value = excluded.secondary_value,
        description = excluded.description,
        updated_at = excluded.updated_at
    `).run(
      ruleObj.code,
      ruleObj.name,
      ruleObj.ruleType,
      ruleObj.numericValue,
      ruleObj.secondaryValue || 0,
      ruleObj.description,
      new Date().toISOString()
    );
  }
  findAllSemesters() {
    return this.db.prepare('SELECT * FROM d10_semesters ORDER BY term_order ASC').all();
  }
  saveSemester(sem) {
    this.db.prepare(`
      INSERT INTO d10_semesters (semester_id, name, term_order, start_date, end_date, reg_opens, reg_closes, is_current)
      VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, 0))
      ON CONFLICT(semester_id) DO UPDATE SET
        name = excluded.name,
        start_date = excluded.start_date,
        end_date = excluded.end_date,
        reg_opens = excluded.reg_opens,
        reg_closes = excluded.reg_closes
    `).run(sem.semesterId, sem.name, sem.termOrder, sem.startDate, sem.endDate, sem.regOpens, sem.regCloses, sem.isCurrent ? 1 : 0);
  }
  saveAudit(adminId, action, targetId) {
    this.db.prepare('INSERT INTO d10_audit_logs (admin_id, action, target_id, timestamp) VALUES (?, ?, ?, ?)')
      .run(adminId, action, targetId, new Date().toISOString());
  }
  findAudits() {
    return this.db.prepare('SELECT * FROM d10_audit_logs ORDER BY id DESC LIMIT 40').all();
  }
}

// ==================== SS-11 Level 2/3 Managers ====================
class AccountAdminManager {
  constructor(authManager, adminDB) {
    this.auth = authManager;
    this.adminDB = adminDB;
  }
  _ensureAdmin(adminId) {
    if (this.auth.getRole(adminId) !== 'ADMINISTRATOR') {
      throw new Error('Access denied: Administrator permission required');
    }
  }
  createUser(adminId, dto) {
    this._ensureAdmin(adminId);
    const newId = this.auth.createAccount(dto.email, dto.name, dto.role, dto.password || 'Password123!', dto);
    this.adminDB.saveAudit(adminId, `CREATE_USER (${dto.role})`, newId);
    return newId;
  }
  deactivateUser(adminId, userId, active = false) {
    this._ensureAdmin(adminId);
    if (adminId === userId && !active) {
      throw new Error('Administrator cannot deactivate their own active session account');
    }
    const ok = this.auth.setAccountActive(userId, active);
    this.adminDB.saveAudit(adminId, active ? 'ACTIVATE_USER' : 'DEACTIVATE_USER', userId);
    return ok;
  }
  assignRole(adminId, userId, role) {
    this._ensureAdmin(adminId);
    if (adminId === userId && role !== 'ADMINISTRATOR') {
      throw new Error('Administrator cannot remove the ADMINISTRATOR role from their own active account');
    }
    const ok = this.auth.updateRole(userId, role);
    this.adminDB.saveAudit(adminId, `ASSIGN_ROLE (${role})`, userId);
    return ok;
  }
}

class RuleManager {
  constructor(authManager, adminDB) {
    this.auth = authManager;
    this.adminDB = adminDB;
  }
  _ensureAdmin(adminId) {
    if (this.auth.getRole(adminId) !== 'ADMINISTRATOR') {
      throw new Error('Access denied: Administrator permission required');
    }
  }
  getRules(adminId = null) {
    if (adminId) this._ensureAdmin(adminId);
    return this.adminDB.findAllRules();
  }
  saveRule(adminId, dto) {
    this._ensureAdmin(adminId);
    const candidate = hydrateRuleObject({
      code: String(dto.code || '').trim().toUpperCase(),
      name: dto.name,
      rule_type: dto.ruleType,
      numeric_value: Number(dto.numericValue),
      secondary_value: Number(dto.secondaryValue || 0),
      description: dto.description || ''
    });

    const existingRows = this.adminDB.findAllRules();
    for (const row of existingRows) {
      if (row.code === candidate.getCode()) continue;
      const other = hydrateRuleObject(row);
      const conflictMsg = candidate.conflictsWith(other);
      if (conflictMsg) {
        throw new Error(conflictMsg);
      }
    }
    // Self range validation check
    const selfMsg = candidate.conflictsWith({ ruleType: 'NONE', numericValue: 0, secondaryValue: 0 });
    if (selfMsg) throw new Error(selfMsg);

    this.adminDB.saveRule(candidate);
    this.adminDB.saveAudit(adminId, `SAVE_RULE (${candidate.numericValue})`, candidate.code);
    return this.adminDB.findAllRules();
  }
  getCreditLimits(_programId = 'CSE-BSC') {
    const rows = this.adminDB.findAllRules();
    const minRow = rows.find(r => r.rule_type === 'MIN_CREDITS');
    const maxRow = rows.find(r => r.rule_type === 'MAX_CREDITS');
    const gpaRow = rows.find(r => r.rule_type === 'GPA_LOAD');
    return {
      minCredits: minRow ? Number(minRow.numeric_value) : 9,
      maxCredits: maxRow ? Number(maxRow.numeric_value) : 18,
      probationGpa: gpaRow ? Number(gpaRow.numeric_value) : 2.0,
      probationMaxCredits: gpaRow ? Number(gpaRow.secondary_value) : 12
    };
  }
}

class SemesterManager {
  constructor(authManager, adminDB) {
    this.auth = authManager;
    this.adminDB = adminDB;
  }
  _ensureAdmin(adminId) {
    if (this.auth.getRole(adminId) !== 'ADMINISTRATOR') {
      throw new Error('Access denied: Administrator permission required');
    }
  }
  getAllSemesters() {
    return this.adminDB.findAllSemesters();
  }
  getCurrentSemester() {
    const cur = this.adminDB.findAllSemesters().find(s => s.is_current === 1);
    return cur ? cur.semester_id : 'Fall-2026';
  }
  getTermOrder(semesterId) {
    const all = this.adminDB.findAllSemesters();
    const sem = all.find(s => s.semester_id === semesterId);
    if (sem) return sem.term_order;
    // Dynamically compute chronological order for projected future semesters (e.g. Fall-2029, Spring-2030)
    const match = /^(Spring|Fall)-(\d{4})$/.exec(String(semesterId || ''));
    if (match) {
      const term = match[1];
      const year = Number(match[2]);
      // Base anchor: Fall-2025 is term_order 1, Spring-2026 is 2, Fall-2026 is 3, ...
      return (year - 2025) * 2 + (term === 'Fall' ? 1 : 0);
    }
    return 99;
  }
  isValidSemester(semesterId) {
    return this.adminDB.findAllSemesters().some(s => s.semester_id === semesterId);
  }
  getFutureSemesters(startSemesterId = null) {
    const all = this.adminDB.findAllSemesters();
    if (startSemesterId) {
      const start = all.find(s => s.semester_id === startSemesterId);
      if (start) return all.filter(s => s.term_order >= start.term_order);
    }
    const cur = all.find(s => s.is_current === 1);
    const curOrder = cur ? cur.term_order : 3;
    return all.filter(s => s.term_order > curOrder);
  }
  createOrUpdateSemester(adminId, dto) {
    this._ensureAdmin(adminId);
    if (!dto.semesterId || !dto.name || !dto.startDate || !dto.endDate) {
      throw new Error('Semester ID, name, start date and end date are required');
    }
    if (dto.endDate <= dto.startDate) {
      throw new Error(`Invalid dates: semester end date (${dto.endDate}) must be after start date (${dto.startDate})`);
    }
    const regOpens = dto.regOpens || dto.startDate;
    const regCloses = dto.regCloses || dto.startDate;
    if (regCloses < regOpens || regCloses > dto.endDate) {
      throw new Error(`Invalid registration period (${regOpens} to ${regCloses}): must close after opening and before semester ends`);
    }

    // Check date overlap against other semesters
    const existing = this.adminDB.findAllSemesters();
    for (const s of existing) {
      if (s.semester_id === dto.semesterId) continue;
      if (dto.startDate <= s.end_date && dto.endDate >= s.start_date) {
        throw new Error(`Date conflict: ${dto.semesterId} (${dto.startDate}..${dto.endDate}) overlaps existing semester ${s.semester_id} (${s.start_date}..${s.end_date})`);
      }
    }

    const maxOrder = existing.reduce((m, s) => Math.max(m, s.term_order), 0);
    const currMatch = existing.find(s => s.semester_id === dto.semesterId);
    this.adminDB.saveSemester({
      semesterId: dto.semesterId,
      name: dto.name,
      termOrder: currMatch ? currMatch.term_order : maxOrder + 1,
      startDate: dto.startDate,
      endDate: dto.endDate,
      regOpens,
      regCloses,
      isCurrent: currMatch ? currMatch.is_current : 0
    });
    this.adminDB.saveAudit(adminId, 'CONFIGURE_SEMESTER', dto.semesterId);
    return this.getAllSemesters();
  }
}

// ==================== SS-12 Reporting Service (FR-24) ====================
class ReportingManager {
  constructor(db, authManager, profileManager, delayManager, requirementsManager) {
    this.db = db;
    this.auth = authManager;
    this.profiles = profileManager;
    this.delays = delayManager;
    this.requirements = requirementsManager;
  }

  generate(adminId, reportType = 'GRADUATION_SUMMARY', filter = {}) {
    if (this.auth.getRole(adminId) !== 'ADMINISTRATOR') {
      throw new Error('Access denied: Administrator permission required to generate reports');
    }
    let students = this.profiles.getAllStudents();
    if (filter.track && filter.track !== 'ALL') {
      students = students.filter(s => s.track === filter.track);
    }

    const predictions = this.delays.detectForStudents(students.map(s => s.student_id));
    const onTrackCount = predictions.filter(p => !p.delayed).length;
    const delayedCount = predictions.filter(p => p.delayed).length;

    // Course demand across saved/submitted study plans + section enrollments
    const planRows = this.db.prepare('SELECT semesters_json FROM d5_study_plans').all();
    const demandCounts = {};
    for (const pr of planRows) {
      const sems = JSON.parse(pr.semesters_json);
      for (const sem of sems) {
        if (filter.semesterId && filter.semesterId !== 'ALL' && sem.semesterId !== filter.semesterId) continue;
        for (const code of sem.courses || []) {
          demandCounts[code] = (demandCounts[code] || 0) + 1;
        }
      }
    }

    const courses = this.db.prepare('SELECT code, name, department FROM d3_courses ORDER BY code ASC').all();
    const courseDemand = courses
      .map(c => {
        const failedCount = this.db.prepare("SELECT COUNT(*) AS c FROM d2_course_records WHERE course_code = ? AND grade = 'F'").get(c.code).c;
        return {
          code: c.code,
          name: c.name,
          department: c.department,
          plannedStudents: demandCounts[c.code] || 0,
          failedCount
        };
      })
      .filter(c => c.plannedStudents > 0 || c.failedCount > 0)
      .sort((a, b) => b.plannedStudents - a.plannedStudents || b.failedCount - a.failedCount);

    const reportId = `RPT-${Date.now().toString().slice(-5)}`;
    const summary = {
      reportId,
      reportType,
      filtersUsed: {
        programId: filter.programId || 'CSE-BSC',
        track: filter.track || 'ALL',
        semesterId: filter.semesterId || 'ALL'
      },
      generatedAt: new Date().toISOString(),
      totalStudents: students.length,
      onTrackCount,
      delayedCount,
      studentRows: predictions.map(p => ({
        studentId: p.studentId,
        studentName: p.studentName || p.studentId,
        track: p.track || '',
        expectedSemester: p.expectedSemester || '-',
        predictedSemester: p.predictedSemester || '-',
        status: p.delayed ? `Delayed (+${p.delaySemesters})` : 'On Track',
        reasons: (p.reasons || []).map(r => r.explanation).join('; ') || 'None'
      })),
      courseDemand
    };

    this.db.prepare(`
      INSERT INTO d11_generated_reports (report_id, report_type, filters_json, summary_json, generated_by, generated_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(reportId, reportType, JSON.stringify(summary.filtersUsed), JSON.stringify(summary), adminId, summary.generatedAt);

    return summary;
  }

  exportCsv(reportId) {
    const row = this.db.prepare('SELECT * FROM d11_generated_reports WHERE report_id = ?').get(reportId);
    if (!row) throw new Error('Report not found');
    const summary = JSON.parse(row.summary_json);
    const lines = [
      `DegreePath Academic Report (${summary.reportId}) - Generated ${summary.generatedAt}`,
      `Program,${summary.filtersUsed.programId},Track,${summary.filtersUsed.track},Semester,${summary.filtersUsed.semesterId}`,
      '',
      'STUDENT GRADUATION & DELAY COHORT',
      'Student ID,Name,Track,Expected Graduation,Predicted Graduation,Status,Delay Reasons'
    ];
    for (const s of summary.studentRows) {
      lines.push(`"${s.studentId}","${s.studentName}","${s.track}","${s.expectedSemester}","${s.predictedSemester}","${s.status}","${s.reasons.replace(/"/g, '""')}"`);
    }
    lines.push('', 'COURSE DEMAND & DELAY BOTTLENECKS', 'Course Code,Course Name,Department,Planned Study-Plan Demand,Failed Student Count');
    for (const c of summary.courseDemand) {
      lines.push(`"${c.code}","${c.name}","${c.department}",${c.plannedStudents},${c.failedCount}`);
    }
    return lines.join('\r\n');
  }
}

class AccountAdminController { constructor(mgr) { this.accounts = mgr; } }
class RuleController { constructor(mgr) { this.rules = mgr; } }
class SemesterController { constructor(mgr) { this.semesters = mgr; } }

module.exports = {
  MinCreditRule, MaxCreditRule, GpaLoadRule, AdminDB,
  AccountAdminManager, RuleManager, SemesterManager, ReportingManager,
  AccountAdminController, RuleController, SemesterController
};
