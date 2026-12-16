/**
 * SS-05 Plan Generation Service & SS-06 Plan Validation Service
 * (Owner: Michael Ayman — PM2 Section 1.4.3, 2.3, 3.4.3, 4.3)
 * Managers: EligibilityManager, ScheduleManager, VariantManager + PlanValidationManager
 * SOLID Hierarchy: ISchedulingConstraint -> PrerequisiteConstraint, CreditLimitConstraint, OfferingConstraint
 */

// ==================== SOLID: ISchedulingConstraint Implementations (OCP & LSP) ====================
class PrerequisiteConstraint {
  constructor(prereqManager) {
    this.prereq = prereqManager;
  }
  isSatisfied(code, _semesterId, draftContext) {
    return this.prereq.arePrerequisitesMet(code, draftContext.completedBeforeThisTerm);
  }
}

class CreditLimitConstraint {
  isSatisfied(code, _semesterId, draftContext) {
    const courseCredits = draftContext.courseCreditsMap.get(code) || 3;
    return (draftContext.currentSemesterCredits + courseCredits) <= draftContext.maxCredits;
  }
}

class OfferingConstraint {
  constructor(requirementsManager) {
    this.requirements = requirementsManager;
  }
  isSatisfied(code, semesterId, _draftContext) {
    return this.requirements.isOffered(code, semesterId);
  }
}

// ==================== SS-05 Plan Generation Managers (Stateless) ====================
class EligibilityManager {
  constructor(recordManager, profileManager, catalogBrowse, requirementsManager) {
    this.records = recordManager;
    this.profiles = profileManager;
    this.catalog = catalogBrowse;
    this.requirements = requirementsManager;
  }

  validateRequest(req) {
    if (!req || !req.studentId) {
      return { ok: false, error: 'studentId is required to generate a study plan' };
    }
    return { ok: true };
  }

  selectEligibleCourses(req) {
    const check = this.validateRequest(req);
    if (!check.ok) throw new Error(check.error);

    const prof = this.profiles.getProfile(req.studentId);
    const track = req.trackOverride || prof.track;
    const completed = req.completedOverride || this.records.getCompletedCourses(req.studentId);
    const completedSet = new Set(completed);

    const reqCourses = this.requirements.getRequiredCoursesForTrack(prof.program_id, track);
    const remaining = reqCourses.filter(c => !completedSet.has(c.code));

    // Prioritize preferred courses if specified by student (FR-09.1)
    const preferredSet = new Set((req.preferredCourses || []).map(c => String(c).toUpperCase()));
    const excludedNotes = [];
    for (const pref of preferredSet) {
      if (completedSet.has(pref)) {
        excludedNotes.push({ code: pref, reason: 'Already completed in academic record' });
      } else if (!remaining.some(r => r.code === pref)) {
        if (this.catalog.existsCourse(pref)) {
          const extra = this.catalog.getCourse(pref);
          remaining.push({ code: extra.code, name: extra.name, credits: extra.credits, req_type: 'ELECTIVE', preferred: true });
        } else {
          excludedNotes.push({ code: pref, reason: 'Course code not found in catalog' });
        }
      }
    }

    remaining.sort((a, b) => {
      const pa = preferredSet.has(a.code) ? 0 : 1;
      const pb = preferredSet.has(b.code) ? 0 : 1;
      if (pa !== pb) return pa - pb;
      return a.code.localeCompare(b.code);
    });

    return {
      profile: prof,
      completed,
      eligibleCourses: remaining,
      excludedNotes
    };
  }
}

class ScheduleManager {
  constructor(eligibilityManager, catalogBrowse, prereqManager, requirementsManager, adminRules, adminSemesters) {
    this.eligibility = eligibilityManager;
    this.catalog = catalogBrowse;
    this.prereq = prereqManager;
    this.requirements = requirementsManager;
    this.rules = adminRules;
    this.semesters = adminSemesters;
    this.constraints = [
      new OfferingConstraint(requirementsManager),
      new PrerequisiteConstraint(prereqManager),
      new CreditLimitConstraint()
    ];
  }

  generatePlan(req) {
    const { profile, completed, eligibleCourses, excludedNotes } = this.eligibility.selectEligibleCourses(req);
    const limits = this.rules.getCreditLimits(profile.program_id);
    const targetMax = req.targetLoad
      ? Math.min(limits.maxCredits, Math.max(3, Number(req.targetLoad)))
      : Math.min(limits.maxCredits, 12);

    const futureSemesters = this.semesters.getFutureSemesters(req.startSemester);
    const courseCreditsMap = new Map(eligibleCourses.map(c => [c.code, c.credits]));
    const courseInfoMap = new Map(eligibleCourses.map(c => [c.code, c]));

    const unscheduled = new Set(eligibleCourses.map(c => c.code));
    const completedSoFar = new Set(completed);
    const plannedSemesters = [];

    for (const sem of futureSemesters) {
      if (unscheduled.size === 0) break;
      const termCourses = [];
      let termCredits = 0;

      for (const code of [...unscheduled]) {
        const draftContext = {
          completedBeforeThisTerm: [...completedSoFar],
          currentSemesterCredits: termCredits,
          maxCredits: targetMax,
          courseCreditsMap
        };
        const allOk = this.constraints.every(c => c.isSatisfied(code, sem.semester_id, draftContext));
        if (allOk) {
          const info = courseInfoMap.get(code);
          termCourses.push({
            code,
            name: info.name,
            credits: info.credits,
            prerequisites: this.prereq.getPrerequisites(code)
          });
          termCredits += info.credits;
          unscheduled.delete(code);
        }
      }

      if (termCourses.length > 0) {
        for (const tc of termCourses) completedSoFar.add(tc.code);
        plannedSemesters.push({
          semesterId: sem.semester_id,
          semesterName: sem.name,
          courses: termCourses.map(c => c.code),
          courseDetails: termCourses,
          credits: termCredits
        });
      }
    }

    if (unscheduled.size > 0) {
      throw new Error(`Could not schedule required course(s) [${[...unscheduled].join(', ')}] in configured future semesters due to missing offerings or unmet prerequisites.`);
    }

    const totalCredits = plannedSemesters.reduce((s, sem) => s + sem.credits, 0);
    return {
      studentId: profile.student_id,
      programId: profile.program_id,
      track: req.trackOverride || profile.track,
      targetLoad: targetMax,
      totalCredits,
      semesters: plannedSemesters,
      excludedNotes,
      creditLimits: limits
    };
  }
}

class VariantManager {
  constructor(scheduleManager, adminRules) {
    this.schedule = scheduleManager;
    this.rules = adminRules;
  }

  generateVariants(studentId, baseLoad = 12) {
    const limits = this.rules.getCreditLimits('CSE-BSC');
    const candidateLoads = [
      { label: 'Accelerated Load (Fastest Graduation)', load: limits.maxCredits },
      { label: 'Balanced Standard Load',                load: Math.min(limits.maxCredits, Math.max(9, baseLoad)) },
      { label: 'Light / Flexible Load',                 load: Math.max(6, limits.minCredits) }
    ];

    const seenSignatures = new Set();
    const variants = [];
    for (const cand of candidateLoads) {
      try {
        const draft = this.schedule.generatePlan({ studentId, targetLoad: cand.load });
        const sig = draft.semesters.map(s => `${s.semesterId}:${s.courses.join(',')}`).join('|');
        if (!seenSignatures.has(sig)) {
          seenSignatures.add(sig);
          variants.push({
            variantName: cand.label,
            targetLoad: cand.load,
            ...draft
          });
        }
      } catch (_e) {
        // Skip invalid load variant
      }
    }
    return variants;
  }
}

// ==================== SS-06 Plan Validation & Management (FR-10, FR-11, FR-12) ====================
class PlanValidationManager {
  constructor(db, catalogBrowse, prereqManager, adminRules, recordManager, variantManager) {
    this.db = db;
    this.catalog = catalogBrowse;
    this.prereq = prereqManager;
    this.rules = adminRules;
    this.records = recordManager;
    this.variants = variantManager;
  }

  validate(studentId, semesters) {
    const limits = this.rules.getCreditLimits('CSE-BSC');
    const completed = new Set(this.records.getCompletedCourses(studentId));
    const errors = [];
    let totalCredits = 0;

    // Collect all planned courses across all semesters to check if any later course was already unlocked earlier
    const allPlanned = semesters.flatMap(s => s.courses || []);

    semesters.forEach((sem, idx) => {
      const isFinalTerm = idx === semesters.length - 1;
      let semCredits = 0;
      for (const code of sem.courses) {
        const course = this.catalog.getCourse(code);
        if (!course) {
          errors.push(`${sem.semesterId}: Course ${code} does not exist in catalog.`);
          continue;
        }
        semCredits += course.credits;
        const reqs = this.prereq.getPrerequisites(code);
        const missing = reqs.filter(r => !completed.has(r));
        if (missing.length > 0) {
          errors.push(`${sem.semesterId}: ${code} is missing prerequisite(s) [${missing.join(', ')}] which must be completed in an earlier semester.`);
        }
      }
      totalCredits += semCredits;
      if (semCredits > limits.maxCredits) {
        errors.push(`${sem.semesterId}: ${semCredits} credit hours exceeds maximum limit of ${limits.maxCredits} hours.`);
      }
      if (!isFinalTerm && semCredits > 0 && semCredits < limits.minCredits) {
        // Check if any course scheduled in a LATER semester already had all prerequisites met right now!
        const laterCourses = semesters.slice(idx + 1).flatMap(s => s.courses || []);
        const unlockedLater = laterCourses.filter(c => this.prereq.arePrerequisitesMet(c, [...completed]));
        if (unlockedLater.length > 0) {
          errors.push(`${sem.semesterId}: ${semCredits} credit hours is below minimum full-time limit of ${limits.minCredits} hours (eligible course ${unlockedLater[0]} can be moved into ${sem.semesterId}).`);
        }
      }
      for (const code of sem.courses) completed.add(code);
    });

    return {
      valid: errors.length === 0,
      totalCredits,
      limits,
      errors
    };
  }

  _hydrateSemesters(semesters) {
    return semesters.map(s => {
      const details = (s.courses || []).map(code => {
        const c = this.catalog.getCourse(code);
        return c ? { code: c.code, name: c.name, credits: c.credits } : { code, name: code, credits: 3 };
      });
      const credits = details.reduce((sum, c) => sum + c.credits, 0);
      return {
        semesterId: s.semesterId,
        courses: details.map(d => d.code),
        courseDetails: details,
        credits
      };
    });
  }

  getPlans(studentId) {
    const rows = this.db.prepare('SELECT * FROM d5_study_plans WHERE student_id = ? ORDER BY created_at DESC').all(studentId);
    return rows.map(r => {
      const feedback = this.db.prepare('SELECT * FROM d8_plan_feedback WHERE plan_id = ? ORDER BY created_at ASC').all(r.plan_id);
      const hydrated = this._hydrateSemesters(JSON.parse(r.semesters_json));
      const validation = this.validate(studentId, hydrated);
      return {
        planId: r.plan_id,
        studentId: r.student_id,
        name: r.name,
        status: r.status,
        totalCredits: r.total_credits,
        semesters: hydrated,
        rejectionReason: r.rejection_reason,
        reviewedBy: r.reviewed_by,
        reviewedAt: r.reviewed_at,
        createdAt: r.created_at,
        feedback,
        validation
      };
    });
  }

  getActivePlan(studentId) {
    const plans = this.getPlans(studentId);
    return plans.find(p => p.status === 'APPROVED')
      || plans.find(p => p.status === 'SUBMITTED')
      || plans[0]
      || null;
  }

  getSubmittedPlansForAdvisor(advisorId) {
    const rows = this.db.prepare(`
      SELECT p.*, sp.name AS student_name, sp.university_id, sp.track
      FROM d5_study_plans p
      JOIN d2_student_profiles sp ON sp.student_id = p.student_id
      WHERE sp.advisor_id = ?
      ORDER BY CASE WHEN p.status = 'SUBMITTED' THEN 0 ELSE 1 END, p.created_at DESC
    `).all(advisorId);
    return rows.map(r => ({
      planId: r.plan_id,
      studentId: r.student_id,
      studentName: r.student_name,
      universityId: r.university_id,
      track: r.track,
      name: r.name,
      status: r.status,
      totalCredits: r.total_credits,
      semesters: this._hydrateSemesters(JSON.parse(r.semesters_json)),
      rejectionReason: r.rejection_reason,
      reviewedAt: r.reviewed_at,
      feedback: this.db.prepare('SELECT * FROM d8_plan_feedback WHERE plan_id = ? ORDER BY created_at ASC').all(r.plan_id)
    }));
  }

  save(studentId, name, semesters) {
    const hydrated = this._hydrateSemesters(semesters);
    const val = this.validate(studentId, hydrated);
    if (!val.valid) {
      throw new Error(`Cannot save invalid plan: ${val.errors.join(' | ')}`);
    }
    const planId = `PLN-${Date.now().toString().slice(-5)}`;
    this.db.prepare(`
      INSERT INTO d5_study_plans (plan_id, student_id, name, status, total_credits, semesters_json, created_at)
      VALUES (?, ?, ?, 'DRAFT', ?, ?, ?)
    `).run(planId, studentId, name || 'Saved Study Plan', val.totalCredits, JSON.stringify(hydrated), new Date().toISOString());
    return this.getPlans(studentId).find(p => p.planId === planId);
  }

  update(planId, semesters, name) {
    const row = this.db.prepare('SELECT * FROM d5_study_plans WHERE plan_id = ?').get(planId);
    if (!row) throw new Error('Study plan not found');
    if (row.status === 'SUBMITTED') {
      throw new Error('This plan is currently Submitted for advisor review and cannot be edited until the advisor decides (FR-11.6)');
    }
    const hydrated = this._hydrateSemesters(semesters);
    const val = this.validate(row.student_id, hydrated);
    if (!val.valid) {
      throw new Error(`Revalidation failed: ${val.errors.join(' | ')}`);
    }
    this.db.prepare(`
      UPDATE d5_study_plans
      SET semesters_json = ?, total_credits = ?, name = COALESCE(?, name), status = 'DRAFT', rejection_reason = ''
      WHERE plan_id = ?
    `).run(JSON.stringify(hydrated), val.totalCredits, name || null, planId);
    return this.getPlans(row.student_id).find(p => p.planId === planId);
  }

  delete(planId) {
    const row = this.db.prepare('SELECT * FROM d5_study_plans WHERE plan_id = ?').get(planId);
    if (!row) throw new Error('Study plan not found');
    if (row.status === 'SUBMITTED') throw new Error('Cannot delete a plan while it is Submitted to an advisor');
    this.db.prepare('DELETE FROM d5_study_plans WHERE plan_id = ?').run(planId);
    return true;
  }

  submitForReview(planId) {
    const row = this.db.prepare('SELECT * FROM d5_study_plans WHERE plan_id = ?').get(planId);
    if (!row) throw new Error('Study plan not found');
    if (row.status === 'SUBMITTED') throw new Error('Plan is already submitted');
    const hydrated = this._hydrateSemesters(JSON.parse(row.semesters_json));
    const val = this.validate(row.student_id, hydrated);
    if (!val.valid) throw new Error(`Cannot submit invalid plan: ${val.errors.join(' | ')}`);
    this.db.prepare("UPDATE d5_study_plans SET status = 'SUBMITTED', rejection_reason = '' WHERE plan_id = ?").run(planId);
    return this.getPlans(row.student_id).find(p => p.planId === planId);
  }

  generateAlternatives(studentId) {
    return this.variants.generateVariants(studentId, 12);
  }
}

class EligibilityController { constructor(mgr) { this.eligibility = mgr; } }
class ScheduleController { constructor(mgr) { this.schedule = mgr; } }
class VariantController { constructor(mgr) { this.variants = mgr; } }

module.exports = {
  PrerequisiteConstraint, CreditLimitConstraint, OfferingConstraint,
  EligibilityManager, ScheduleManager, VariantManager, PlanValidationManager,
  EligibilityController, ScheduleController, VariantController
};
