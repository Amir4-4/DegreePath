/**
 * SS-02 Student Service (Owner: Amir Emil — PM2 Section 1.4.1, 2.1, 3.4.1, 4.1)
 * Managers: ProfileManager (IStudentProfile), RecordManager (IAcademicRecord), ProgressManager (IAcademicProgress)
 * SOLID Hierarchy: IRecordRule -> CourseCodeRule, GradeScaleRule, SemesterFormatRule
 */

// ==================== SOLID: IRecordRule Implementations (OCP & LSP) ====================
class CourseCodeRule {
  constructor(pattern = /^[A-Z]{3}\d{3}$/) {
    this.pattern = pattern;
  }
  isValid(code, _sem, _grade) {
    if (!this.pattern.test(String(code || '').trim())) {
      return { ok: false, error: 'Course code must match format like CSE251' };
    }
    return { ok: true };
  }
}

class GradeScaleRule {
  constructor() {
    this.allowed = ['A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D+', 'D', 'F'];
  }
  isValid(_code, _sem, grade) {
    if (!this.allowed.includes(String(grade || '').trim().toUpperCase())) {
      return { ok: false, error: `Invalid grade "${grade}". Allowed: ${this.allowed.join(', ')}` };
    }
    return { ok: true };
  }
}

class SemesterFormatRule {
  constructor(termRegex = /^(Fall|Spring|Summer)-\d{4}$/) {
    this.termRegex = termRegex;
  }
  isValid(_code, sem, _grade) {
    if (!this.termRegex.test(String(sem || '').trim())) {
      return { ok: false, error: 'Semester must follow format Fall-2026 or Spring-2027' };
    }
    return { ok: true };
  }
}

// ==================== StudentDB Repository (IStudentDB) ====================
class StudentDB {
  constructor(db) {
    this.db = db;
  }
  findProfile(studentId) {
    return this.db.prepare('SELECT * FROM d2_student_profiles WHERE student_id = ?').get(studentId);
  }
  findAllProfiles() {
    return this.db.prepare('SELECT * FROM d2_student_profiles ORDER BY student_id ASC').all();
  }
  saveProfile(studentId, update) {
    this.db.prepare(`
      UPDATE d2_student_profiles
      SET phone = COALESCE(?, phone), track = COALESCE(?, track), name = COALESCE(?, name)
      WHERE student_id = ?
    `).run(update.phone ?? null, update.track ?? null, update.name ?? null, studentId);
    return this.findProfile(studentId);
  }
  findByAdvisor(advisorId) {
    return this.db.prepare('SELECT * FROM d2_student_profiles WHERE advisor_id = ? ORDER BY student_id ASC').all(advisorId);
  }
  findRecords(studentId) {
    return this.db.prepare(`
      SELECT r.*, c.name AS course_name, c.department
      FROM d2_course_records r
      LEFT JOIN d3_courses c ON c.code = r.course_code
      WHERE r.student_id = ?
      ORDER BY r.id ASC
    `).all(studentId);
  }
  saveRecord(studentId, courseCode, semester, grade, credits) {
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO d2_course_records (student_id, course_code, semester, grade, credits, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(student_id, course_code) DO UPDATE SET
        semester = excluded.semester,
        grade = excluded.grade,
        credits = excluded.credits,
        updated_at = excluded.updated_at
    `).run(studentId, courseCode, semester, grade, credits, now);
  }
}

// ==================== Level 2/3 Managers & Controllers ====================
class ProfileManager {
  constructor(requirementsService, studentDB) {
    this.requirements = requirementsService;
    this.studentDB = studentDB;
  }
  getProfile(studentId) {
    const prof = this.studentDB.findProfile(studentId);
    if (!prof) throw new Error(`Student ${studentId} not found`);
    const program = this.requirements.getProgram(prof.program_id);
    return { ...prof, programName: program ? program.name : prof.program_id };
  }
  updateProfile(studentId, update) {
    return this.studentDB.saveProfile(studentId, update);
  }
  getProgram(studentId) {
    const prof = this.getProfile(studentId);
    return prof.program_id;
  }
  getAssignedStudents(advisorId) {
    return this.studentDB.findByAdvisor(advisorId);
  }
  isAssigned(advisorId, studentId) {
    const prof = this.studentDB.findProfile(studentId);
    return !!prof && prof.advisor_id === advisorId;
  }
  getStudentEmail(studentId) {
    const prof = this.studentDB.findProfile(studentId);
    return prof ? prof.email : null;
  }
  getAllStudents() {
    return this.studentDB.findAllProfiles();
  }
}

class RecordManager {
  constructor(authService, catalogBrowse, studentDB) {
    this.auth = authService;
    this.catalog = catalogBrowse;
    this.studentDB = studentDB;
    this.rules = [new CourseCodeRule(), new SemesterFormatRule(), new GradeScaleRule()];
  }

  _checkAccess(callerUser, studentId) {
    const role = this.auth.getRole(callerUser.id);
    if (role === 'ADMINISTRATOR') return;
    if (role === 'STUDENT' && callerUser.studentId === studentId) return;
    throw new Error('Unauthorized to modify this student academic record');
  }

  getRecords(studentId) {
    return this.studentDB.findRecords(studentId);
  }

  addCourseRecord(callerUser, studentId, code, semester, grade = 'A') {
    this._checkAccess(callerUser, studentId);
    const normCode = String(code || '').trim().toUpperCase();
    const normGrade = String(grade || 'A').trim().toUpperCase();
    const normSem = String(semester || '').trim();

    for (const rule of this.rules) {
      const res = rule.isValid(normCode, normSem, normGrade);
      if (!res.ok) throw new Error(res.error);
    }
    if (!this.catalog.existsCourse(normCode)) {
      throw new Error(`Course "${normCode}" does not exist in the Course Catalog`);
    }
    const course = this.catalog.getCourse(normCode);
    this.studentDB.saveRecord(studentId, normCode, normSem, normGrade, course.credits);
    return this.getRecords(studentId);
  }

  updateGrade(callerUser, studentId, code, grade) {
    this._checkAccess(callerUser, studentId);
    const normCode = String(code || '').trim().toUpperCase();
    const normGrade = String(grade || '').trim().toUpperCase();
    const existing = this.getRecords(studentId).find(r => r.course_code === normCode);
    if (!existing) throw new Error(`Course ${normCode} is not in student ${studentId}'s academic record`);

    for (const rule of this.rules) {
      const res = rule.isValid(normCode, existing.semester, normGrade);
      if (!res.ok) throw new Error(res.error);
    }
    this.studentDB.saveRecord(studentId, normCode, existing.semester, normGrade, existing.credits);
    return this.getRecords(studentId);
  }

  getCompletedCourses(studentId) {
    return this.getRecords(studentId)
      .filter(r => r.grade !== 'F')
      .map(r => r.course_code);
  }

  getFailedCourses(studentId) {
    return this.getRecords(studentId)
      .filter(r => r.grade === 'F')
      .map(r => r.course_code);
  }
}

class ProgressManager {
  constructor(recordManager, requirementsService, studentDB) {
    this.records = recordManager;
    this.requirements = requirementsService;
    this.studentDB = studentDB;
  }

  getProgress(studentId) {
    const prof = this.studentDB.findProfile(studentId);
    if (!prof) throw new Error(`Student ${studentId} not found`);
    const allRecs = this.records.getRecords(studentId);
    const passed = allRecs.filter(r => r.grade !== 'F');
    const failed = allRecs.filter(r => r.grade === 'F');

    const gradePoints = { 'A+': 4.0, 'A': 4.0, 'A-': 3.7, 'B+': 3.3, 'B': 3.0, 'B-': 2.7, 'C+': 2.3, 'C': 2.0, 'C-': 1.7, 'D+': 1.3, 'D': 1.0, 'F': 0.0 };
    let totalPts = 0, totalAttempted = 0;
    for (const r of allRecs) {
      const gp = gradePoints[r.grade] ?? 0;
      totalPts += gp * r.credits;
      totalAttempted += r.credits;
    }
    const gpa = totalAttempted > 0 ? Number((totalPts / totalAttempted).toFixed(2)) : 0;

    const reqCourses = this.requirements.getRequiredCoursesForTrack(prof.program_id, prof.track);
    const totalRequiredCredits = this.requirements.getTotalCredits(prof.program_id);
    const passedSet = new Set(passed.map(r => r.course_code));

    const completedReqs = reqCourses.filter(c => passedSet.has(c.code));
    const remainingReqs = reqCourses.filter(c => !passedSet.has(c.code));
    const earnedCredits = passed.reduce((s, r) => s + r.credits, 0);
    const percentage = totalRequiredCredits > 0
      ? Math.min(100, Number(((earnedCredits / totalRequiredCredits) * 100).toFixed(1)))
      : 0;

    return {
      studentId,
      programId: prof.program_id,
      track: prof.track,
      earnedCredits,
      requiredCredits: totalRequiredCredits,
      remainingCredits: Math.max(0, totalRequiredCredits - earnedCredits),
      percentage,
      gpa,
      completedRequirements: completedReqs,
      remainingRequirements: remainingReqs,
      failedCourses: failed
    };
  }

  getRemainingRequirements(studentId) {
    return this.getProgress(studentId).remainingRequirements.map(c => c.code);
  }

  getCompletedCredits(studentId) {
    return this.getProgress(studentId).earnedCredits;
  }

  getCompletionPercentage(studentId) {
    return this.getProgress(studentId).percentage;
  }
}

class ProfileController { constructor(mgr) { this.profile = mgr; } }
class RecordController { constructor(mgr) { this.records = mgr; } }
class ProgressController { constructor(mgr) { this.progress = mgr; } }

module.exports = {
  CourseCodeRule, GradeScaleRule, SemesterFormatRule,
  StudentDB, ProfileManager, RecordManager, ProgressManager,
  ProfileController, RecordController, ProgressController
};
