/**
 * SS-07 Graduation Service & SS-08 Scenario Service
 * (Owner: Omar Hossam — PM2 Section 1.4.4, 2.4, 3.4.4, 4.4)
 * Managers: SimulationManager, PredictionManager, DelayManager + ScenarioManager
 * SOLID Hierarchy: IDelayRule -> FailedCourseRule, BlockedPrereqRule, LowCreditLoadRule
 */

// ==================== SOLID: IDelayRule Implementations (OCP & LSP) ====================
class FailedCourseRule {
  constructor(recordManager) {
    this.records = recordManager;
  }
  evaluate(studentId, _prediction) {
    const failed = this.records.getFailedCourses(studentId);
    if (failed.length > 0) {
      return {
        category: 'FAILED_COURSES',
        explanation: `Failed course(s) [${failed.join(', ')}] must be retaken before graduation.`
      };
    }
    return null;
  }
}

class BlockedPrereqRule {
  constructor(recordManager, catalogDB) {
    this.records = recordManager;
    this.catalogDB = catalogDB;
  }
  evaluate(studentId, _prediction) {
    const failed = this.records.getFailedCourses(studentId);
    if (failed.length === 0) return null;
    const allEdges = this.catalogDB.findAllEdges();
    const blocked = allEdges
      .filter(e => failed.includes(e.required_code))
      .map(e => e.course_code);
    if (blocked.length > 0) {
      return {
        category: 'BLOCKED_PREREQUISITE_CHAIN',
        explanation: `Unpassed prerequisite(s) [${failed.join(', ')}] block downstream required course(s): ${[...new Set(blocked)].join(', ')}.`
      };
    }
    return null;
  }
}

class LowCreditLoadRule {
  constructor(minAvgLoad = 10) {
    this.minAvgLoad = minAvgLoad;
  }
  evaluate(_studentId, prediction) {
    if (!prediction || !prediction.roadmap || prediction.roadmap.length === 0) return null;
    const total = prediction.roadmap.reduce((s, r) => s + r.credits, 0);
    const avg = total / prediction.roadmap.length;
    if (prediction.delayed && avg < this.minAvgLoad) {
      return {
        category: 'LOW_CREDIT_LOAD',
        explanation: `Average planned load (${avg.toFixed(1)} credits/semester) is below the ${this.minAvgLoad}-credit pace needed for on-time graduation.`
      };
    }
    return null;
  }
}

// ==================== PredictionDB Repository (IPredictionDB) ====================
class PredictionDB {
  constructor(db) {
    this.db = db;
  }
  savePrediction(p) {
    this.db.prepare(`
      INSERT INTO d6_predictions (student_id, expected_semester, predicted_semester, remaining_semesters, delayed, delay_semesters, roadmap_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      p.studentId,
      p.expectedSemester,
      p.predictedSemester,
      p.remainingSemesters,
      p.delayed ? 1 : 0,
      p.delaySemesters,
      JSON.stringify(p.roadmap),
      new Date().toISOString()
    );
  }
  findLatest(studentId) {
    const r = this.db.prepare('SELECT * FROM d6_predictions WHERE student_id = ? ORDER BY id DESC LIMIT 1').get(studentId);
    if (!r) return null;
    return {
      studentId: r.student_id,
      expectedSemester: r.expected_semester,
      predictedSemester: r.predicted_semester,
      remainingSemesters: r.remaining_semesters,
      delayed: !!r.delayed,
      delaySemesters: r.delay_semesters,
      roadmap: JSON.parse(r.roadmap_json),
      createdAt: r.created_at
    };
  }
  saveReasons(studentId, reasons) {
    this.db.prepare('DELETE FROM d6_delay_reasons WHERE student_id = ?').run(studentId);
    const ins = this.db.prepare('INSERT INTO d6_delay_reasons (student_id, category, explanation, created_at) VALUES (?, ?, ?, ?)');
    const now = new Date().toISOString();
    for (const r of reasons) {
      ins.run(studentId, r.category, r.explanation, now);
    }
  }
}

// ==================== SS-07 Managers ====================
class SimulationManager {
  constructor(prereqManager, requirementsManager, adminRules, adminSemesters, catalogBrowse) {
    this.prereq = prereqManager;
    this.requirements = requirementsManager;
    this.rules = adminRules;
    this.semesters = adminSemesters;
    this.catalog = catalogBrowse;
  }

  _buildProjectedHorizon(configuredFuture, extraTermsCount = 12) {
    const list = configuredFuture.map(s => ({ ...s, isProjected: false }));
    let lastId = list.length > 0 ? list[list.length - 1].semester_id : 'Spring-2029';
    let lastOrder = list.length > 0 ? list[list.length - 1].term_order : 8;

    const parseTerm = id => {
      const m = /^(Spring|Fall)-(\d{4})$/.exec(id);
      return m ? { season: m[1], year: Number(m[2]) } : { season: 'Spring', year: 2029 };
    };

    let cur = parseTerm(lastId);
    for (let i = 0; i < extraTermsCount; i++) {
      if (cur.season === 'Spring') {
        cur = { season: 'Fall', year: cur.year };
      } else {
        cur = { season: 'Spring', year: cur.year + 1 };
      }
      lastOrder += 1;
      const semId = `${cur.season}-${cur.year}`;
      list.push({
        semester_id: semId,
        name: `${cur.season} ${cur.year}`,
        term_order: lastOrder,
        isProjected: true
      });
    }
    return list;
  }

  simulate(programId, track, completedCodes, maxLoadOverride = null, extraCourses = [], retakeCourses = []) {
    const limits = this.rules.getCreditLimits(programId);
    const maxCredits = maxLoadOverride
      ? Math.min(limits.maxCredits, Math.max(3, Number(maxLoadOverride)))
      : 12;

    const reqCourses = this.requirements.getRequiredCoursesForTrack(programId, track);
    // Isolated in-memory copy of completed courses
    const completedSet = new Set(completedCodes);
    const retakeSet = new Set((retakeCourses || []).map(c => String(c).trim().toUpperCase()).filter(Boolean));

    // Any course being retaken MUST be removed from completedSet so it is scheduled and repeated (+credits & prereq order)
    for (const rCode of retakeSet) {
      completedSet.delete(rCode);
    }

    const remainingMap = new Map();
    const visiting = new Set();

    // Recursively add a course and any uncompleted prerequisites it depends on
    const addWithPrerequisites = (rawCode, flags = {}) => {
      const code = String(rawCode || '').trim().toUpperCase();
      if (!code || visiting.has(code)) return;
      if (completedSet.has(code) && !flags.forceRetake) return;

      const info = this.catalog.getCourse(code);
      if (!info) {
        throw new Error(`Course "${code}" does not exist in the Course Catalog`);
      }

      visiting.add(code);
      const prereqs = this.prereq.getPrerequisites(code);
      for (const reqCode of prereqs) {
        if (!completedSet.has(reqCode) && !remainingMap.has(reqCode)) {
          addWithPrerequisites(reqCode, { addedAsPrereqFor: code });
        }
      }
      visiting.delete(code);

      if (!remainingMap.has(code)) {
        remainingMap.set(code, {
          code: info.code,
          name: info.name,
          credits: info.credits,
          isRetake: !!flags.forceRetake,
          isExtra: !!flags.isExtra,
          addedAsPrereqFor: flags.addedAsPrereqFor || null
        });
      } else if (flags.forceRetake) {
        remainingMap.get(code).isRetake = true;
      }
    };

    for (const c of reqCourses) {
      if (!completedSet.has(c.code)) {
        addWithPrerequisites(c.code);
      }
    }
    for (const rCode of retakeSet) {
      addWithPrerequisites(rCode, { forceRetake: true });
    }
    for (const extra of extraCourses) {
      addWithPrerequisites(extra, { isExtra: true });
    }

    const configuredFuture = this.semesters.getFutureSemesters();
    const horizon = this._buildProjectedHorizon(configuredFuture, 12);
    const lastConfiguredId = configuredFuture.length > 0
      ? configuredFuture[configuredFuture.length - 1].semester_id
      : null;

    const simulatedSemesters = [];

    for (const sem of horizon) {
      if (remainingMap.size === 0) break;
      const termCourses = [];
      let termCredits = 0;

      // Snapshot completed before this term so prerequisites cannot be taken in the same semester
      const doneBeforeTerm = [...completedSet];

      // Compute downstream prerequisite chain depth among remaining courses so critical-path bottlenecks schedule first
      const depthMemo = new Map();
      const getUnlockDepth = (cCode, stack = new Set()) => {
        if (depthMemo.has(cCode)) return depthMemo.get(cCode);
        if (stack.has(cCode)) return 1;
        stack.add(cCode);
        let best = 1;
        for (const otherCode of remainingMap.keys()) {
          if (otherCode === cCode) continue;
          const otherPrereqs = this.prereq.getPrerequisites(otherCode);
          if (otherPrereqs.includes(cCode)) {
            best = Math.max(best, 1 + getUnlockDepth(otherCode, stack));
          }
        }
        stack.delete(cCode);
        depthMemo.set(cCode, best);
        return best;
      };

      // Sort candidates deterministically: longest critical prerequisite chain first, then retakes, then code order
      const candidates = [...remainingMap.entries()].sort(([aCode, aInfo], [bCode, bInfo]) => {
        const depthDiff = getUnlockDepth(bCode) - getUnlockDepth(aCode);
        if (depthDiff !== 0) return depthDiff;
        if (aInfo.isRetake !== bInfo.isRetake) return aInfo.isRetake ? -1 : 1;
        return aCode.localeCompare(bCode);
      });

      for (const [code, info] of candidates) {
        if (termCredits + info.credits > maxCredits) continue;
        // Check real offerings for configured calendar semesters; for projected horizon terms, mirror last configured term's offerings
        const offered = sem.isProjected
          ? (!lastConfiguredId || this.requirements.isOffered(code, lastConfiguredId))
          : this.requirements.isOffered(code, sem.semester_id);
        if (!offered) continue;
        if (!this.prereq.arePrerequisitesMet(code, doneBeforeTerm)) continue;

        termCourses.push({
          code,
          name: info.name,
          credits: info.credits,
          isRetake: !!info.isRetake,
          isExtra: !!info.isExtra,
          addedAsPrereqFor: info.addedAsPrereqFor
        });
        termCredits += info.credits;
        remainingMap.delete(code);
      }

      if (termCourses.length > 0) {
        for (const tc of termCourses) completedSet.add(tc.code);
        simulatedSemesters.push({
          term: sem.semester_id,
          termName: sem.name,
          termOrder: sem.term_order,
          courseCodes: termCourses.map(c => c.code),
          courses: termCourses,
          credits: termCredits
        });
      }
    }

    if (remainingMap.size > 0) {
      throw new Error(
        `Unable to schedule course(s) [${[...remainingMap.keys()].join(', ')}]: verify that the course and its prerequisites have active semester offerings.`
      );
    }

    return simulatedSemesters;
  }
}

class PredictionManager {
  constructor(simulationManager, profileManager, recordManager, planValidation, adminSemesters, predictionDB) {
    this.simulation = simulationManager;
    this.profiles = profileManager;
    this.records = recordManager;
    this.plans = planValidation;
    this.semesters = adminSemesters;
    this.predictionDB = predictionDB;
  }

  _compareSemesters(expectedId, predictedId) {
    const expOrd = this.semesters.getTermOrder(expectedId);
    const predOrd = this.semesters.getTermOrder(predictedId);
    const diff = predOrd - expOrd;
    return {
      delayed: diff > 0,
      delaySemesters: Math.max(0, diff),
      deltaSemesters: diff
    };
  }

  predict(studentId, persist = true) {
    const prof = this.profiles.getProfile(studentId);
    const allRecs = this.records.getRecords(studentId);
    if (!allRecs || allRecs.length === 0) {
      throw new Error('Academic record is incomplete. Please add your completed courses first.');
    }

    const completed = this.records.getCompletedCourses(studentId);
    const roadmap = this.simulation.simulate(prof.program_id, prof.track, completed, 12);
    const currentSem = this.semesters.getCurrentSemester();
    const predictedSemester = roadmap.length > 0
      ? roadmap[roadmap.length - 1].term
      : currentSem;

    const cmp = this._compareSemesters(prof.expected_grad_semester, predictedSemester);
    const result = {
      studentId,
      studentName: prof.name,
      track: prof.track,
      expectedSemester: prof.expected_grad_semester,
      predictedSemester,
      remainingSemesters: roadmap.length,
      delayed: cmp.delayed,
      delaySemesters: cmp.delaySemesters,
      statusLabel: cmp.delayed ? `Delayed (+${cmp.delaySemesters} semester${cmp.delaySemesters > 1 ? 's' : ''})` : 'On Track',
      roadmap
    };

    if (persist) {
      this.predictionDB.savePrediction(result);
    }
    return result;
  }

  predictWith(studentId, overrides = {}) {
    const prof = this.profiles.getProfile(studentId);
    // Deep copy of student's completed courses so the real academic record is NEVER mutated
    const completedCopy = [...this.records.getCompletedCourses(studentId)];

    const track = overrides.newTrack || prof.track;
    const maxLoad = overrides.creditLoad ? Number(overrides.creditLoad) : 12;
    const extraCourses = overrides.addCourse ? [String(overrides.addCourse).trim().toUpperCase()] : [];
    const retakeCourses = overrides.retakeCourse ? [String(overrides.retakeCourse).trim().toUpperCase()] : [];

    const roadmap = this.simulation.simulate(
      prof.program_id,
      track,
      completedCopy,
      maxLoad,
      extraCourses,
      retakeCourses
    );
    const predictedSemester = roadmap.length > 0
      ? roadmap[roadmap.length - 1].term
      : this.semesters.getCurrentSemester();

    const totalCredits = roadmap.reduce((s, r) => s + r.credits, 0);
    const maxSemesterCredits = roadmap.reduce((m, r) => Math.max(m, r.credits), 0);
    const avgCreditsPerSem = roadmap.length > 0
      ? Number((totalCredits / roadmap.length).toFixed(1))
      : 0;

    const cmp = this._compareSemesters(prof.expected_grad_semester, predictedSemester);
    return {
      studentId,
      track,
      creditLoad: maxLoad,
      expectedSemester: prof.expected_grad_semester,
      predictedSemester,
      remainingSemesters: roadmap.length,
      totalCredits,
      avgCreditsPerSem,
      maxSemesterCredits,
      delayed: cmp.delayed,
      delaySemesters: cmp.delaySemesters,
      roadmap
    };
  }
}

class DelayManager {
  constructor(predictionManager, recordManager, catalogDB, predictionDB) {
    this.prediction = predictionManager;
    this.predictionDB = predictionDB;
    this.delayRules = [
      new FailedCourseRule(recordManager),
      new BlockedPrereqRule(recordManager, catalogDB),
      new LowCreditLoadRule(10)
    ];
  }

  detect(studentId) {
    const pred = this.prediction.predict(studentId, true);
    const reasons = [];
    for (const rule of this.delayRules) {
      const r = rule.evaluate(studentId, pred);
      if (r) reasons.push(r);
    }
    if (pred.delayed && reasons.length === 0) {
      reasons.push({
        category: 'CURRICULUM_SEQUENCE_LENGTH',
        explanation: `Remaining prerequisite sequence requires ${pred.remainingSemesters} semesters beyond expected ${pred.expectedSemester}.`
      });
    }
    this.predictionDB.saveReasons(studentId, reasons);
    return {
      ...pred,
      reasons
    };
  }

  getReasons(studentId) {
    return this.detect(studentId).reasons;
  }

  detectForStudents(studentIds) {
    return (studentIds || []).map(id => {
      try {
        return this.detect(id);
      } catch (e) {
        return { studentId: id, delayed: false, error: e.message, reasons: [] };
      }
    });
  }
}

// ==================== SS-08 Scenario Service (FR-15 & FR-16) ====================
class ScenarioManager {
  constructor(db, predictionManager, adminRules, catalogBrowse, adminSemesters) {
    this.db = db;
    this.prediction = predictionManager;
    this.rules = adminRules;
    this.catalog = catalogBrowse;
    this.semesters = adminSemesters;
  }

  _validateCreditLoad(rawLoad, limits) {
    const load = Number(rawLoad);
    if (!Number.isFinite(load) || load < 3 || load > limits.maxCredits) {
      throw new Error(`${rawLoad} credit hours violates academic credit limits (allowed: 3 to ${limits.maxCredits} hours)`);
    }
    return load;
  }

  run(studentId, input) {
    if (!input || !input.changeType) {
      throw new Error('Please choose a scenario change type');
    }
    const prof = this.prediction.profiles.getProfile(studentId);
    const limits = this.rules.getCreditLimits(prof.program_id);
    const allRecords = this.prediction.records.getRecords(studentId);
    const completedCodes = this.prediction.records.getCompletedCourses(studentId);
    const reqCourses = this.prediction.simulation.requirements.getRequiredCoursesForTrack(prof.program_id, prof.track);

    const overrides = {};
    // Apply creditLoad if provided, defaulting to baseline 12 hrs/semester for non-load scenarios
    const effectiveLoad = input.creditLoad !== undefined && input.creditLoad !== null && input.creditLoad !== ''
      ? this._validateCreditLoad(input.creditLoad, limits)
      : 12;
    overrides.creditLoad = effectiveLoad;

    if (input.changeType === 'CREDIT_LOAD') {
      overrides.creditLoad = this._validateCreditLoad(input.creditLoad, limits);
    } else if (input.changeType === 'ADD_COURSE') {
      const code = String(input.addCourse || '').trim().toUpperCase();
      if (!code || !this.catalog.existsCourse(code)) {
        throw new Error(`Course "${code}" does not exist in the Course Catalog`);
      }
      if (completedCodes.includes(code)) {
        throw new Error(`Course ${code} is already completed in your academic record. Choose "Retake Failed / Completed Course" to repeat it.`);
      }
      if (reqCourses.some(r => r.code === code)) {
        throw new Error(`Course ${code} is already included in your remaining degree requirements. Choose an additional elective course.`);
      }
      overrides.addCourse = code;
    } else if (input.changeType === 'RETAKE_COURSE') {
      const code = String(input.retakeCourse || '').trim().toUpperCase();
      if (!code || !this.catalog.existsCourse(code)) {
        throw new Error(`Course "${code}" does not exist in the Course Catalog`);
      }
      const existingRec = allRecords.find(r => r.course_code === code);
      if (!existingRec) {
        throw new Error(`Cannot retake ${code}: you have not taken this course yet. Choose "Add Extra Elective Course" instead.`);
      }
      overrides.retakeCourse = code;
    } else if (input.changeType === 'CHANGE_TRACK') {
      if (!input.newTrack) throw new Error('Please choose a target academic track');
      overrides.newTrack = input.newTrack;
    } else {
      throw new Error('Enter at least one valid scenario change');
    }

    const baseline = this.prediction.predict(studentId, false);
    const projected = this.prediction.predictWith(studentId, overrides);

    const baseTotalCredits = baseline.roadmap.reduce((s, r) => s + r.credits, 0);
    const baseAvgCredits = baseline.roadmap.length > 0
      ? Number((baseTotalCredits / baseline.roadmap.length).toFixed(1))
      : 0;

    const baseOrder = this.semesters.getTermOrder(baseline.predictedSemester);
    const projOrder = this.semesters.getTermOrder(projected.predictedSemester);
    const semesterDiff = projOrder - baseOrder;
    const creditDiff = projected.totalCredits - baseTotalCredits;

    let impactSummary = '';
    if (semesterDiff < 0) {
      impactSummary = `Graduates ${Math.abs(semesterDiff)} semester(s) EARLIER (${baseline.predictedSemester} -> ${projected.predictedSemester})`;
    } else if (semesterDiff > 0) {
      impactSummary = `Graduation shifts by +${semesterDiff} semester(s) (${baseline.predictedSemester} -> ${projected.predictedSemester})`;
    } else if (creditDiff !== 0 || projected.avgCreditsPerSem !== baseAvgCredits) {
      impactSummary = `Graduates in ${projected.predictedSemester} (${projected.remainingSemesters} semesters, ${projected.totalCredits} planned credits, avg ${projected.avgCreditsPerSem} hrs/sem)`;
    } else {
      impactSummary = `Same graduation timeline (${projected.predictedSemester}, ${projected.remainingSemesters} semesters, avg ${projected.avgCreditsPerSem} hrs/sem)`;
    }

    return {
      studentId,
      changeType: input.changeType,
      input: {
        changeType: input.changeType,
        creditLoad: overrides.creditLoad,
        ...(overrides.addCourse ? { addCourse: overrides.addCourse } : {}),
        ...(overrides.retakeCourse ? { retakeCourse: overrides.retakeCourse } : {}),
        ...(overrides.newTrack ? { newTrack: overrides.newTrack } : {})
      },
      baselineSemester: baseline.predictedSemester,
      baselineRemainingSemesters: baseline.remainingSemesters,
      baselineTotalCredits: baseTotalCredits,
      baselineAvgCreditsPerSem: baseAvgCredits,
      projectedSemester: projected.predictedSemester,
      semesterDiff,
      impactSummary,
      remainingSemesters: projected.remainingSemesters,
      totalCredits: projected.totalCredits,
      avgCreditsPerSem: projected.avgCreditsPerSem,
      maxSemesterCredits: projected.maxSemesterCredits,
      roadmap: projected.roadmap
    };
  }

  save(studentId, name, input) {
    const res = this.run(studentId, input);
    const id = `SCN-${Date.now().toString().slice(-5)}-${Math.floor(Math.random() * 90 + 10)}`;
    this.db.prepare(`
      INSERT INTO d7_scenarios (scenario_id, student_id, name, change_type, input_json, baseline_semester, projected_semester, remaining_semesters, avg_credits_per_sem, roadmap_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      studentId,
      name || `Scenario (${res.changeType})`,
      res.changeType,
      JSON.stringify(res.input),
      res.baselineSemester,
      res.projectedSemester,
      res.remainingSemesters,
      res.avgCreditsPerSem,
      JSON.stringify(res.roadmap),
      new Date().toISOString()
    );
    return this.list(studentId).find(s => s.scenarioId === id);
  }

  list(studentId) {
    return this.db.prepare('SELECT * FROM d7_scenarios WHERE student_id = ? ORDER BY created_at DESC')
      .all(studentId)
      .map(r => {
        const parsedInput = JSON.parse(r.input_json);
        // Recalculate live against current student record so listed/compared metrics are never stale
        try {
          const live = this.run(studentId, parsedInput);
          return {
            scenarioId: r.scenario_id,
            studentId: r.student_id,
            name: r.name,
            changeType: r.change_type,
            input: live.input,
            baselineSemester: live.baselineSemester,
            projectedSemester: live.projectedSemester,
            remainingSemesters: live.remainingSemesters,
            totalCredits: live.totalCredits,
            avgCreditsPerSem: live.avgCreditsPerSem,
            maxSemesterCredits: live.maxSemesterCredits,
            roadmap: live.roadmap,
            createdAt: r.created_at
          };
        } catch (_e) {
          const roadmap = JSON.parse(r.roadmap_json);
          const totalCredits = roadmap.reduce((s, sem) => s + (sem.credits || 0), 0);
          const maxSemesterCredits = roadmap.reduce((m, sem) => Math.max(m, sem.credits || 0), 0);
          return {
            scenarioId: r.scenario_id,
            studentId: r.student_id,
            name: r.name,
            changeType: r.change_type,
            input: parsedInput,
            baselineSemester: r.baseline_semester,
            projectedSemester: r.projected_semester,
            remainingSemesters: r.remaining_semesters,
            totalCredits,
            avgCreditsPerSem: r.avg_credits_per_sem,
            maxSemesterCredits,
            roadmap,
            createdAt: r.created_at
          };
        }
      });
  }

  delete(scenarioId) {
    return this.db.prepare('DELETE FROM d7_scenarios WHERE scenario_id = ?').run(scenarioId).changes > 0;
  }

  compare(studentId, scenarioIds, priority = 'EARLIEST_GRADUATION') {
    const saved = this.list(studentId);
    const baseline = this.prediction.predict(studentId, false);
    const baseTotal = baseline.roadmap.reduce((s, r) => s + r.credits, 0);
    const baseMax = baseline.roadmap.reduce((m, r) => Math.max(m, r.credits), 0);
    const baseItem = {
      id: 'CURRENT_BASELINE',
      name: 'Current Baseline Prediction',
      changeType: 'BASELINE',
      projectedSemester: baseline.predictedSemester,
      termOrder: this.semesters.getTermOrder(baseline.predictedSemester),
      remainingSemesters: baseline.remainingSemesters,
      totalCredits: baseTotal,
      avgCreditsPerSem: baseline.roadmap.length ? Number((baseTotal / baseline.roadmap.length).toFixed(1)) : 0,
      maxSemesterCredits: baseMax
    };

    const chosen = saved
      .filter(s => (scenarioIds || []).includes(s.scenarioId))
      .map(s => ({
        id: s.scenarioId,
        name: s.name,
        changeType: s.changeType,
        projectedSemester: s.projectedSemester,
        termOrder: this.semesters.getTermOrder(s.projectedSemester),
        remainingSemesters: s.remainingSemesters,
        totalCredits: s.totalCredits,
        avgCreditsPerSem: s.avgCreditsPerSem,
        maxSemesterCredits: s.maxSemesterCredits
      }));

    const items = [baseItem, ...chosen];
    if (items.length < 2) {
      throw new Error('Select at least one saved scenario to compare side by side with your baseline plan');
    }

    let best = items[0];
    let reason = '';
    if (priority === 'LIGHTER_LOAD') {
      best = [...items].sort((a, b) =>
        a.avgCreditsPerSem - b.avgCreditsPerSem ||
        a.maxSemesterCredits - b.maxSemesterCredits ||
        a.termOrder - b.termOrder
      )[0];
      reason = `Lightest workload (${best.avgCreditsPerSem} avg hrs/sem, peak ${best.maxSemesterCredits} hrs/sem).`;
    } else {
      best = [...items].sort((a, b) =>
        a.termOrder - b.termOrder ||
        a.remainingSemesters - b.remainingSemesters ||
        a.avgCreditsPerSem - b.avgCreditsPerSem
      )[0];
      reason = `Earliest graduation semester (${best.projectedSemester} in ${best.remainingSemesters} semesters, ${best.totalCredits} planned credits).`;
    }

    return {
      priority,
      bestId: best.id,
      bestName: best.name,
      explanation: reason,
      items: items.map(it => ({ ...it, isRecommended: it.id === best.id }))
    };
  }
}

class SimulationController { constructor(mgr) { this.sim = mgr; } }
class PredictionController { constructor(mgr) { this.prediction = mgr; } }
class DelayController { constructor(mgr) { this.delay = mgr; } }

module.exports = {
  FailedCourseRule, BlockedPrereqRule, LowCreditLoadRule,
  PredictionDB, SimulationManager, PredictionManager, DelayManager, ScenarioManager,
  SimulationController, PredictionController, DelayController
};
