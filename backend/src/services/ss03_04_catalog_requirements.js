/**
 * SS-03 Catalog Service & SS-04 Requirements Service
 * (Owner: Marwan Ahmed — PM2 Section 1.4.2, 2.2, 3.4.2, 4.2)
 * Managers: CourseManager, CatalogBrowseManager, PrerequisiteManager + RequirementsManager
 * SOLID Hierarchy: IGraphRule -> SelfReferenceRule, AcyclicGraphRule
 */

// ==================== SOLID: IGraphRule Implementations (OCP & LSP) ====================
class SelfReferenceRule {
  check(code, prereqs, _allEdges) {
    if (prereqs.includes(code)) {
      return { ok: false, error: 'A course cannot be its own prerequisite' };
    }
    return { ok: true };
  }
}

class AcyclicGraphRule {
  check(code, prereqs, allEdges) {
    // Build adjacency map replacing `code`'s prerequisites with the new candidate list
    const adj = new Map();
    for (const edge of allEdges) {
      if (edge.course_code === code) continue;
      if (!adj.has(edge.course_code)) adj.set(edge.course_code, []);
      adj.get(edge.course_code).push(edge.required_code);
    }
    adj.set(code, [...prereqs]);

    // DFS from each prereq to see if `code` is reachable -> cycle!
    const findPathToCode = (curr, target, path, visited) => {
      if (curr === target) return [...path, curr];
      if (visited.has(curr)) return null;
      visited.add(curr);
      const nexts = adj.get(curr) || [];
      for (const nxt of nexts) {
        const res = findPathToCode(nxt, target, [...path, curr], visited);
        if (res) return res;
      }
      return null;
    };

    for (const req of prereqs) {
      const cycle = findPathToCode(req, code, [code], new Set());
      if (cycle) {
        return { ok: false, error: `Circular chain rejected: ${cycle.join(' -> ')}` };
      }
    }
    return { ok: true };
  }
}

// ==================== CatalogDB Repository (ICatalogDB) ====================
class CatalogDB {
  constructor(db) {
    this.db = db;
  }
  findAllCourses() {
    const courses = this.db.prepare('SELECT * FROM d3_courses ORDER BY code ASC').all();
    const edges = this.db.prepare('SELECT * FROM d3_prerequisites ORDER BY required_code ASC').all();
    const map = {};
    for (const e of edges) {
      if (!map[e.course_code]) map[e.course_code] = [];
      map[e.course_code].push(e.required_code);
    }
    return courses.map(c => ({ ...c, prerequisites: map[c.code] || [] }));
  }
  findCourse(code) {
    const c = this.db.prepare('SELECT * FROM d3_courses WHERE code = ?').get(code);
    if (!c) return null;
    const prereqs = this.findPrerequisites(code);
    return { ...c, prerequisites: prereqs };
  }
  searchByKeyword(keyword) {
    const q = `%${String(keyword || '').trim().toLowerCase()}%`;
    return this.findAllCourses().filter(c =>
      c.code.toLowerCase().includes(q.replace(/%/g, '')) ||
      c.name.toLowerCase().includes(q.replace(/%/g, '')) ||
      c.department.toLowerCase().includes(q.replace(/%/g, ''))
    );
  }
  saveCourse(dto) {
    this.db.prepare(`
      INSERT INTO d3_courses (code, name, description, credits, department)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(code) DO UPDATE SET
        name = excluded.name,
        description = excluded.description,
        credits = excluded.credits,
        department = excluded.department
    `).run(dto.code, dto.name, dto.description || '', Number(dto.credits), dto.department);
  }
  deleteCourse(code) {
    this.db.prepare('DELETE FROM d3_prerequisites WHERE course_code = ? OR required_code = ?').run(code, code);
    return this.db.prepare('DELETE FROM d3_courses WHERE code = ?').run(code).changes > 0;
  }
  findPrerequisites(code) {
    return this.db.prepare('SELECT required_code FROM d3_prerequisites WHERE course_code = ? ORDER BY required_code ASC')
      .all(code).map(r => r.required_code);
  }
  findAllEdges() {
    return this.db.prepare('SELECT * FROM d3_prerequisites').all();
  }
  savePrerequisitesAtomic(code, prereqs) {
    this.db.exec('BEGIN TRANSACTION');
    try {
      this.db.prepare('DELETE FROM d3_prerequisites WHERE course_code = ?').run(code);
      const ins = this.db.prepare('INSERT INTO d3_prerequisites (course_code, required_code) VALUES (?, ?)');
      for (const req of prereqs) {
        ins.run(code, req);
      }
      this.db.exec('COMMIT');
      return true;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }
}

// ==================== SS-03 Level 2/3 Managers ====================
class CatalogBrowseManager {
  constructor(catalogDB) {
    this.catalogDB = catalogDB;
  }
  getCourse(code) {
    return this.catalogDB.findCourse(String(code || '').trim().toUpperCase());
  }
  existsCourse(code) {
    return !!this.getCourse(code);
  }
  searchCourses(keyword = '') {
    if (!keyword) return this.catalogDB.findAllCourses();
    return this.catalogDB.searchByKeyword(keyword);
  }
}

class CourseManager {
  constructor(requirementsService, catalogDB) {
    this.requirements = requirementsService;
    this.catalogDB = catalogDB;
  }
  addCourse(dto) {
    const code = String(dto.code || '').trim().toUpperCase();
    if (!/^[A-Z]{3}\d{3}$/.test(code)) throw new Error('Course code must follow format like CSE380');
    if (!dto.name || !dto.department || !dto.credits) throw new Error('Code, name, credits and department are required');
    if (this.catalogDB.findCourse(code)) throw new Error(`Course ${code} already exists in the catalog`);
    this.catalogDB.saveCourse({ ...dto, code, credits: Number(dto.credits) });
    return this.catalogDB.findCourse(code);
  }
  updateCourse(code, dto) {
    const norm = String(code || '').trim().toUpperCase();
    const existing = this.catalogDB.findCourse(norm);
    if (!existing) throw new Error(`Course ${norm} not found`);
    this.catalogDB.saveCourse({
      code: norm,
      name: dto.name || existing.name,
      description: dto.description !== undefined ? dto.description : existing.description,
      credits: dto.credits ? Number(dto.credits) : existing.credits,
      department: dto.department || existing.department
    });
    return this.catalogDB.findCourse(norm);
  }
  removeCourse(code) {
    const norm = String(code || '').trim().toUpperCase();
    if (this.requirements.isCourseRequired(norm)) {
      throw new Error(`Cannot remove ${norm}: it is assigned to a degree program requirement`);
    }
    if (this.requirements.hasRegistrations(norm)) {
      throw new Error(`Cannot remove ${norm}: it has active student records or section enrollments`);
    }
    return this.catalogDB.deleteCourse(norm);
  }
}

class PrerequisiteManager {
  constructor(browseManager, catalogDB) {
    this.browse = browseManager;
    this.catalogDB = catalogDB;
    this.rules = [new SelfReferenceRule(), new AcyclicGraphRule()];
  }
  getPrerequisites(code) {
    return this.catalogDB.findPrerequisites(String(code || '').trim().toUpperCase());
  }
  setPrerequisites(code, prereqs) {
    const norm = String(code || '').trim().toUpperCase();
    if (!this.browse.existsCourse(norm)) throw new Error(`Course ${norm} not found`);
    const cleanPrereqs = [...new Set((prereqs || []).map(p => String(p).trim().toUpperCase()).filter(Boolean))];

    for (const reqCode of cleanPrereqs) {
      if (reqCode !== norm && !this.browse.existsCourse(reqCode)) {
        throw new Error(`Prerequisite course ${reqCode} does not exist in catalog`);
      }
    }

    const allEdges = this.catalogDB.findAllEdges();
    for (const rule of this.rules) {
      const res = rule.check(norm, cleanPrereqs, allEdges);
      if (!res.ok) throw new Error(res.error);
    }

    this.catalogDB.savePrerequisitesAtomic(norm, cleanPrereqs);
    return this.getPrerequisites(norm);
  }
  arePrerequisitesMet(code, completedList) {
    const completedSet = new Set(completedList || []);
    const reqs = this.getPrerequisites(code);
    return reqs.every(r => completedSet.has(r));
  }
}

// ==================== SS-04 Requirements Service (FR-07 & FR-08) ====================
class RequirementsManager {
  constructor(db, catalogBrowse, adminSemesterManager) {
    this.db = db;
    this.catalog = catalogBrowse;
    this.semesters = adminSemesterManager;
  }

  getProgram(programId = 'CSE-BSC') {
    const prog = this.db.prepare('SELECT * FROM d4_programs WHERE program_id = ?').get(programId);
    if (!prog) return null;
    const reqRows = this.db.prepare(`
      SELECT pr.*, c.name, c.credits, c.department
      FROM d4_program_requirements pr
      JOIN d3_courses c ON c.code = pr.course_code
      WHERE pr.program_id = ?
      ORDER BY pr.req_type DESC, pr.course_code ASC
    `).all(programId);
    return { ...prog, requirements: reqRows };
  }

  getTotalCredits(programId = 'CSE-BSC') {
    const p = this.db.prepare('SELECT total_credits FROM d4_programs WHERE program_id = ?').get(programId);
    return p ? p.total_credits : 42;
  }

  getRequiredCoursesForTrack(programId = 'CSE-BSC', track = 'Software Systems') {
    const rows = this.db.prepare(`
      SELECT pr.course_code AS code, pr.req_type, pr.track, c.name, c.credits, c.department
      FROM d4_program_requirements pr
      JOIN d3_courses c ON c.code = pr.course_code
      WHERE pr.program_id = ? AND (pr.track = 'ALL' OR pr.track = ?)
      ORDER BY pr.course_code ASC
    `).all(programId, track);
    return rows;
  }

  defineOrUpdateProgram(programId, name, totalCredits) {
    this.db.prepare(`
      INSERT INTO d4_programs (program_id, name, total_credits)
      VALUES (?, ?, ?)
      ON CONFLICT(program_id) DO UPDATE SET name = excluded.name, total_credits = excluded.total_credits
    `).run(programId, name, Number(totalCredits));
    return this.getProgram(programId);
  }

  addOrUpdateRequirement(programId, courseCode, reqType = 'REQUIRED', track = 'ALL') {
    const code = String(courseCode || '').trim().toUpperCase();
    if (!this.catalog.existsCourse(code)) throw new Error(`Course ${code} is not in the catalog`);
    this.db.prepare(`
      INSERT INTO d4_program_requirements (program_id, course_code, req_type, track)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(program_id, course_code, track) DO UPDATE SET req_type = excluded.req_type
    `).run(programId, code, reqType, track);
    return this.getProgram(programId);
  }

  removeRequirement(programId, courseCode, track = 'ALL') {
    this.db.prepare('DELETE FROM d4_program_requirements WHERE program_id = ? AND course_code = ? AND track = ?')
      .run(programId, courseCode, track);
    return this.getProgram(programId);
  }

  isCourseRequired(courseCode) {
    const r = this.db.prepare('SELECT 1 FROM d4_program_requirements WHERE course_code = ? LIMIT 1').get(courseCode);
    return !!r;
  }

  hasRegistrations(courseCode) {
    const rec = this.db.prepare('SELECT 1 FROM d2_course_records WHERE course_code = ? LIMIT 1').get(courseCode);
    if (rec) return true;
    const sec = this.db.prepare('SELECT 1 FROM d4_sections WHERE course_code = ? AND enrolled > 0 LIMIT 1').get(courseCode);
    return !!sec;
  }

  makeAvailable(courseCode, semesterId) {
    const code = String(courseCode || '').trim().toUpperCase();
    if (!this.catalog.existsCourse(code)) throw new Error(`Course ${code} not found`);
    if (this.semesters && !this.semesters.isValidSemester(semesterId)) {
      throw new Error(`Semester ${semesterId} is not configured`);
    }
    this.db.prepare('INSERT OR IGNORE INTO d4_offerings (course_code, semester_id) VALUES (?, ?)').run(code, semesterId);
    return this.getOfferedCourses(semesterId);
  }

  saveSection(dto) {
    const code = String(dto.courseCode || '').trim().toUpperCase();
    this.makeAvailable(code, dto.semesterId);
    const secId = dto.sectionId || `${code}-${dto.semesterId}-S${dto.sectionNum || '1'}`;
    this.db.prepare(`
      INSERT INTO d4_sections (section_id, course_code, semester_id, section_num, schedule, instructor, capacity, enrolled)
      VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, 0))
      ON CONFLICT(section_id) DO UPDATE SET
        schedule = excluded.schedule,
        instructor = excluded.instructor,
        capacity = excluded.capacity
    `).run(secId, code, dto.semesterId, dto.sectionNum || '01', dto.schedule, dto.instructor, Number(dto.capacity), dto.enrolled || 0);
    return this.getOfferedCourses(dto.semesterId);
  }

  updateCapacity(sectionId, newCapacity) {
    const sec = this.db.prepare('SELECT * FROM d4_sections WHERE section_id = ?').get(sectionId);
    if (!sec) throw new Error(`Section ${sectionId} not found`);
    if (Number(newCapacity) < sec.enrolled) {
      throw new Error(`Cannot set capacity (${newCapacity}) lower than currently enrolled students (${sec.enrolled})`);
    }
    this.db.prepare('UPDATE d4_sections SET capacity = ? WHERE section_id = ?').run(Number(newCapacity), sectionId);
    return this.db.prepare('SELECT * FROM d4_sections WHERE section_id = ?').get(sectionId);
  }

  getOfferedCourses(semesterId) {
    const offs = this.db.prepare(`
      SELECT o.semester_id, c.*
      FROM d4_offerings o
      JOIN d3_courses c ON c.code = o.course_code
      WHERE o.semester_id = ?
      ORDER BY c.code ASC
    `).all(semesterId);
    const secs = this.db.prepare('SELECT * FROM d4_sections WHERE semester_id = ? ORDER BY section_num ASC').all(semesterId);
    return offs.map(c => ({
      ...c,
      sections: secs.filter(s => s.course_code === c.code).map(s => ({
        ...s,
        availableSeats: Math.max(0, s.capacity - s.enrolled)
      }))
    }));
  }

  isOffered(courseCode, semesterId) {
    const r = this.db.prepare('SELECT 1 FROM d4_offerings WHERE course_code = ? AND semester_id = ?').get(courseCode, semesterId);
    return !!r;
  }
}

class CourseController { constructor(mgr) { this.courses = mgr; } }
class CatalogBrowseController { constructor(mgr) { this.browse = mgr; } }
class PrerequisiteController { constructor(mgr) { this.prereq = mgr; } }

module.exports = {
  SelfReferenceRule, AcyclicGraphRule, CatalogDB,
  CatalogBrowseManager, CourseManager, PrerequisiteManager, RequirementsManager,
  CourseController, CatalogBrowseController, PrerequisiteController
};
