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

  simulate(programId, track, completedCodes, maxLoadOverride = null, extraCourses = []) {
    const limits = this.rules.getCreditLimits(programId);
    const maxCredits = maxLoadOverride
      ? Math.min(limits.maxCredits, Math.max(3, Number(maxLoadOverride)))
      : 12;

    const reqCourses = this.requirements.getRequiredCoursesForTrack(programId, track);
    const completedSet = new Set(completedCodes);
    const remainingMap = new Map();

    for (const c of reqCourses) {
      if (!completedSet.has(c.code)) remainingMap.set(c.code, c);
    }
    for (const extra of extraCourses) {
      const norm = String(extra).trim().toUpperCase();
      if (!completedSet.has(norm) && !remainingMap.has(norm) && this.catalog.existsCourse(norm)) {
        remainingMap.set(norm, this.catalog.getCourse(norm));
      }
    }

    const futureSemesters = this.semesters.getFutureSemesters();
    const simulatedSemesters = [];

    for (const sem of futureSemesters) {
      if (remainingMap.size === 0) break;
      const termCourses = [];
      let termCredits = 0;

      // Snapshot completed before this term so prerequisites cannot be taken in the same semester
      const doneBeforeTerm = [...completedSet];

      for (const [code, info] of [...remainingMap.entries()]) {
        if (termCredits + info.credits > maxCredits) continue;
        if (!this.requirements.isOffered(code, sem.semester_id)) continue;
        if (!this.prereq.arePrerequisitesMet(code, doneBeforeTerm)) continue;

        termCourses.push({ code, name: info.name, credits: info.credits });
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
      throw new Error('Academic record is incomplete. Please add your completed courses first (FR-13.1).');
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
    let completed = [...this.records.getCompletedCourses(studentId)];

    // FR-15.4: Retaking a failed/completed course inside the hypothetical copy only (real record untouched!)
    if (overrides.retakeCourse) {
      const retake = String(overrides.retakeCourse).trim().toUpperCase();
      if (!completed.includes(retake)) completed.push(retake);
    }

    const track = overrides.newTrack || prof.track;
    const maxLoad = overrides.creditLoad ? Number(overrides.creditLoad) : 12;
    const extraCourses = overrides.addCourse ? [overrides.addCourse] : [];

    const roadmap = this.simulation.simulate(prof.program_id, track, completed, maxLoad, extraCourses);
    const predictedSemester = roadmap.length > 0
      ? roadmap[roadmap.length - 1].term
      : this.semesters.getCurrentSemester();

    const cmp = this._compareSemesters(prof.expected_grad_semester, predictedSemester);
    return {
      studentId,
      track,
      creditLoad: maxLoad,
      expectedSemester: prof.expected_grad_semester,
      predictedSemester,
      remainingSemesters: roadmap.length,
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

  run(studentId, input) {
    if (!input || !input.changeType) {
      throw new Error('Please choose a scenario change type');
    }
    const limits = this.rules.getCreditLimits('CSE-BSC');
    const overrides = {};

    if (input.changeType === 'CREDIT_LOAD') {
      const load = Number(input.creditLoad);
      if (!load || load > limits.maxCredits || load < 3) {
        throw new Error(`${load} credit hours violates academic credit limits (allowed: 3 to ${limits.maxCredits} hours)`);
      }
      overrides.creditLoad = load;
    } else if (input.changeType === 'ADD_COURSE') {
      const code = String(input.addCourse || '').trim().toUpperCase();
      if (!code || !this.catalog.existsCourse(code)) {
        throw new Error(`Course "${code}" does not exist in the Course Catalog`);
      }
      overrides.addCourse = code;
      if (input.creditLoad) overrides.creditLoad = Number(input.creditLoad);
    } else if (input.changeType === 'RETAKE_COURSE') {
      const code = String(input.retakeCourse || '').trim().toUpperCase();
      if (!code || !this.catalog.existsCourse(code)) {
        throw new Error(`Course "${code}" does not exist in the Course Catalog`);
      }
      overrides.retakeCourse = code;
      if (input.creditLoad) overrides.creditLoad = Number(input.creditLoad);
    } else if (input.changeType === 'CHANGE_TRACK') {
      if (!input.newTrack) throw new Error('Please choose a target academic track');
      overrides.newTrack = input.newTrack;
      if (input.creditLoad) overrides.creditLoad = Number(input.creditLoad);
    } else {
      throw new Error('Enter at least one valid scenario change');
    }

    if (overrides.creditLoad && overrides.creditLoad > limits.maxCredits) {
      throw new Error(`${overrides.creditLoad} credit hours exceeds the maximum of ${limits.maxCredits}`);
    }

    const baseline = this.prediction.predict(studentId, false);
    const projected = this.prediction.predictWith(studentId, overrides);

    const baseOrder = this.semesters.getTermOrder(baseline.predictedSemester);
    const projOrder = this.semesters.getTermOrder(projected.predictedSemester);
    const semesterDiff = projOrder - baseOrder;

    const totalCredits = projected.roadmap.reduce((s, r) => s + r.credits, 0);
    const avgCreditsPerSem = projected.roadmap.length > 0
      ? Number((totalCredits / projected.roadmap.length).toFixed(1))
      : 0;

    return {
      studentId,
      changeType: input.changeType,
      input,
      baselineSemester: baseline.predictedSemester,
      projectedSemester: projected.predictedSemester,
      semesterDiff,
      impactSummary: semesterDiff < 0
        ? `Graduates ${Math.abs(semesterDiff)} semester(s) EARLIER (${baseline.predictedSemester} -> ${projected.predictedSemester})`
        : semesterDiff > 0
          ? `Graduation delays by +${semesterDiff} semester(s) (${baseline.predictedSemester} -> ${projected.predictedSemester})`
          : `Same graduation semester (${projected.predictedSemester})`,
      remainingSemesters: projected.remainingSemesters,
      avgCreditsPerSem,
      roadmap: projected.roadmap
    };
  }

  save(studentId, name, input) {
    const res = this.run(studentId, input);
    const id = `SCN-${Date.now().toString().slice(-5)}`;
    this.db.prepare(`
      INSERT INTO d7_scenarios (scenario_id, student_id, name, change_type, input_json, baseline_semester, projected_semester, remaining_semesters, avg_credits_per_sem, roadmap_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      studentId,
      name || `Scenario (${input.changeType})`,
      input.changeType,
      JSON.stringify(input),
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
      .map(r => ({
        scenarioId: r.scenario_id,
        studentId: r.student_id,
        name: r.name,
        changeType: r.change_type,
        input: JSON.parse(r.input_json),
        baselineSemester: r.baseline_semester,
        projectedSemester: r.projected_semester,
        remainingSemesters: r.remaining_semesters,
        avgCreditsPerSem: r.avg_credits_per_sem,
        roadmap: JSON.parse(r.roadmap_json),
        createdAt: r.created_at
      }));
  }

  delete(scenarioId) {
    return this.db.prepare('DELETE FROM d7_scenarios WHERE scenario_id = ?').run(scenarioId).changes > 0;
  }

  compare(studentId, scenarioIds, priority = 'EARLIEST_GRADUATION') {
    const saved = this.list(studentId);
    const baseline = this.prediction.predict(studentId, false);
    const baseTotal = baseline.roadmap.reduce((s, r) => s + r.credits, 0);
    const baseItem = {
      id: 'CURRENT_BASELINE',
      name: 'Current Baseline Prediction',
      projectedSemester: baseline.predictedSemester,
      termOrder: this.semesters.getTermOrder(baseline.predictedSemester),
      remainingSemesters: baseline.remainingSemesters,
      avgCreditsPerSem: baseline.roadmap.length ? Number((baseTotal / baseline.roadmap.length).toFixed(1)) : 0
    };

    const chosen = saved
      .filter(s => (scenarioIds || []).includes(s.scenarioId))
      .map(s => ({
        id: s.scenarioId,
        name: s.name,
        projectedSemester: s.projectedSemester,
        termOrder: this.semesters.getTermOrder(s.projectedSemester),
        remainingSemesters: s.remainingSemesters,
        avgCreditsPerSem: s.avgCreditsPerSem
      }));

    const items = [baseItem, ...chosen];
    if (items.length < 2) {
      throw new Error('Select at least one saved scenario to compare side by side with your baseline plan (FR-16.1)');
    }

    let best = items[0];
    let reason = '';
    if (priority === 'LIGHTER_LOAD') {
      best = [...items].sort((a, b) => a.avgCreditsPerSem - b.avgCreditsPerSem)[0];
      reason = `Lowest average workload (${best.avgCreditsPerSem} credit hours/semester).`;
    } else {
      best = [...items].sort((a, b) => a.termOrder - b.termOrder || a.remainingSemesters - b.remainingSemesters)[0];
      reason = `Earliest graduation semester (${best.projectedSemester} in ${best.remainingSemesters} semesters).`;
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
