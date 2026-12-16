const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');

// Point SQLite to an isolated temporary database file before loading server/database modules
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'degreepath-whatif-test-'));
const testDbPath = path.join(tmpDir, 'test_degreepath.sqlite');
process.env.DB_PATH = testDbPath;

const { getDb } = require('../src/db/database');
const { app, services } = require('../src/server');

/**
 * In-process Express request dispatcher (verifies real Express route wiring, auth header,
 * request body parsing, and JSON serialization without opening TCP sockets).
 */
function dispatchExpress(method, url, { token, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = new EventEmitter();
    req.method = method.toUpperCase();
    req.url = url;
    req.originalUrl = url;
    req.headers = {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {})
    };
    req.body = body || {};
    req.connection = {};
    req.socket = {};

    // Bypass express.json() stream reading by marking _body = true when req.body is pre-populated
    if (body !== undefined) {
      req._body = true;
    }

    const res = new EventEmitter();
    res.statusCode = 200;
    res.headers = {};
    res.locals = {};
    res.setHeader = (k, v) => { res.headers[k.toLowerCase()] = v; };
    res.getHeader = k => res.headers[k.toLowerCase()];
    res.removeHeader = k => { delete res.headers[k.toLowerCase()]; };
    res.status = code => { res.statusCode = code; return res; };
    res.json = payload => {
      resolve({ status: res.statusCode, body: payload });
      return res;
    };
    res.send = payload => {
      let parsed = payload;
      if (typeof payload === 'string') {
        try { parsed = JSON.parse(payload); } catch (_e) { /* keep raw */ }
      }
      resolve({ status: res.statusCode, body: parsed });
      return res;
    };
    res.end = (chunk = '') => {
      res.send(chunk);
    };

    try {
      app.handle(req, res, err => {
        if (err) reject(err);
        else resolve({ status: 404, body: { error: 'Not Found' } });
      });
    } catch (err) {
      reject(err);
    }
  });
}

describe('DegreePath What-If Scenarios & Baseline Comparison Suite', () => {
  let studentToken = '';
  let db = null;

  before(async () => {
    db = getDb();
    const loginRes = await dispatchExpress('POST', '/api/auth/login', {
      body: { email: 'amir.student@aiu.edu.eg', password: 'Password123!' }
    });
    assert.equal(loginRes.status, 200);
    assert.ok(loginRes.body.token);
    studentToken = loginRes.body.token;
  });

  after(() => {
    try {
      if (db && typeof db.close === 'function') db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch (_e) {
      // Ignore Windows WAL file cleanup timing
    }
  });

  it('1. Baseline prediction for STU-01 (Amir Emil) calculates genuine 3-semester remaining plan', () => {
    const base = services.predictionManager.predict('STU-01', false);
    assert.equal(base.predictedSemester, 'Spring-2028');
    assert.equal(base.remainingSemesters, 3);

    const totalCredits = base.roadmap.reduce((s, r) => s + r.credits, 0);
    const avgLoad = Number((totalCredits / base.roadmap.length).toFixed(1));
    assert.equal(totalCredits, 21);
    assert.equal(avgLoad, 7.0);
    assert.deepEqual(base.roadmap.map(r => r.credits), [12, 6, 3]);
  });

  it('2. Express API POST /api/scenarios/run passes changeType, creditLoad, and selected course to backend', async () => {
    const res = await dispatchExpress('POST', '/api/scenarios/run', {
      token: studentToken,
      body: {
        studentId: 'STU-01',
        input: {
          changeType: 'ADD_COURSE',
          creditLoad: 12,
          addCourse: 'CSE375'
        }
      }
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.changeType, 'ADD_COURSE');
    assert.deepEqual(res.body.input, {
      changeType: 'ADD_COURSE',
      creditLoad: 12,
      addCourse: 'CSE375'
    });
    assert.equal(res.body.totalCredits, 24);
    assert.equal(res.body.avgCreditsPerSem, 8.0);
  });

  it('3. RETAKE_COURSE repeats selected course, respects prerequisites/dependents, and updates metrics', async () => {
    // Case A: Retaking critical-path prerequisite CSE201 (Data Structures)
    // Removes CSE201 from completed copy -> blocks CSE261, CSE301, CSE305 until CSE201 is retaken in Spring-2027!
    const retakeCritical = await dispatchExpress('POST', '/api/scenarios/run', {
      token: studentToken,
      body: {
        studentId: 'STU-01',
        input: { changeType: 'RETAKE_COURSE', creditLoad: 12, retakeCourse: 'CSE201' }
      }
    });
    assert.equal(retakeCritical.status, 200);
    assert.equal(retakeCritical.body.projectedSemester, 'Fall-2028');
    assert.equal(retakeCritical.body.remainingSemesters, 4);
    assert.equal(retakeCritical.body.totalCredits, 24);
    assert.equal(retakeCritical.body.avgCreditsPerSem, 6.0);

    // Verify CSE201 is scheduled in Spring-2027 as a retake BEFORE CSE261/CSE301/CSE305 in Fall-2027
    const spring27 = retakeCritical.body.roadmap[0];
    assert.equal(spring27.term, 'Spring-2027');
    assert.ok(spring27.courseCodes.includes('CSE201'));
    assert.ok(spring27.courses.find(c => c.code === 'CSE201')?.isRetake);
    assert.ok(!spring27.courseCodes.includes('CSE301'), 'CSE301 must wait until CSE201 retake finishes');
    assert.ok(!spring27.courseCodes.includes('CSE261'), 'CSE261 must wait until CSE201 retake finishes');

    // Case B: Retaking CSE251 (Software Engineering) -> adds +3 credits without adding a 4th semester
    const retakeNonBottleneck = services.scenarioManager.run('STU-01', {
      changeType: 'RETAKE_COURSE',
      creditLoad: 12,
      retakeCourse: 'CSE251'
    });
    assert.equal(retakeNonBottleneck.projectedSemester, 'Spring-2028');
    assert.equal(retakeNonBottleneck.remainingSemesters, 3);
    assert.equal(retakeNonBottleneck.totalCredits, 24);
    assert.equal(retakeNonBottleneck.avgCreditsPerSem, 8.0);
    assert.ok(!retakeNonBottleneck.roadmap[0].courseCodes.includes('CSE341'), 'CSE341 depends on CSE251 and must shift to Fall-2027');
    assert.ok(retakeNonBottleneck.roadmap[1].courseCodes.includes('CSE341'));

    // Case C: Retaking a course whose own prerequisite was failed (F) must schedule the failed prerequisite FIRST
    // Create an isolated check using SimulationManager where CSE102 is failed and student retakes CSE201
    const simWithFailedPrereq = services.simulationManager.simulate(
      'CSE-BSC',
      'Software Systems',
      ['CSE101', 'MAT101', 'MAT102'], // CSE102 not passed!
      12,
      [],
      ['CSE201']
    );
    const termOf102 = simWithFailedPrereq.findIndex(s => s.courseCodes.includes('CSE102'));
    const termOf201 = simWithFailedPrereq.findIndex(s => s.courseCodes.includes('CSE201'));
    assert.ok(termOf102 >= 0 && termOf201 > termOf102, 'Prerequisite CSE102 must be scheduled in an earlier term than retaken CSE201');

    // Case D: Reject retaking a course the student has never taken
    assert.throws(
      () => services.scenarioManager.run('STU-01', { changeType: 'RETAKE_COURSE', creditLoad: 12, retakeCourse: 'CSE375' }),
      /have not taken this course yet/i
    );
  });

  it('4. CREDIT_LOAD recalculates semester distribution, graduation term, and extends horizon for low loads', () => {
    // Load = 6 hrs/sem -> 21 credits across 4 semesters ([6, 6, 6, 3]), Fall-2028, avg 5.3 hrs/sem
    const load6 = services.scenarioManager.run('STU-01', { changeType: 'CREDIT_LOAD', creditLoad: 6 });
    assert.equal(load6.projectedSemester, 'Fall-2028');
    assert.equal(load6.remainingSemesters, 4);
    assert.equal(load6.totalCredits, 21);
    assert.equal(load6.avgCreditsPerSem, 5.3);
    assert.equal(load6.maxSemesterCredits, 6);
    assert.deepEqual(load6.roadmap.map(r => r.credits), [6, 6, 6, 3]);

    // Load = 3 hrs/sem -> 21 credits across 7 semesters (extends past Spring-2029 to Spring-2030!), avg 3.0 hrs/sem
    const load3 = services.scenarioManager.run('STU-01', { changeType: 'CREDIT_LOAD', creditLoad: 3 });
    assert.equal(load3.projectedSemester, 'Spring-2030');
    assert.equal(load3.remainingSemesters, 7);
    assert.equal(load3.totalCredits, 21);
    assert.equal(load3.avgCreditsPerSem, 3.0);
    assert.equal(load3.maxSemesterCredits, 3);

    // Load = 9 hrs/sem -> redistributes [12, 6, 3] into [9, 9, 3], keeping Spring-2028 (3 semesters) with lower peak load (9 vs 12)
    const load9 = services.scenarioManager.run('STU-01', { changeType: 'CREDIT_LOAD', creditLoad: 9 });
    assert.equal(load9.projectedSemester, 'Spring-2028');
    assert.equal(load9.remainingSemesters, 3);
    assert.equal(load9.avgCreditsPerSem, 7.0);
    assert.equal(load9.maxSemesterCredits, 9);
    assert.deepEqual(load9.roadmap.map(r => r.credits), [9, 9, 3]);

    // Load = 15 hrs/sem -> legitimately matches 12 hrs/sem because CSE301 -> CSE401 -> CSE402 requires 3 sequential terms
    const load15 = services.scenarioManager.run('STU-01', { changeType: 'CREDIT_LOAD', creditLoad: 15 });
    assert.equal(load15.projectedSemester, 'Spring-2028');
    assert.equal(load15.remainingSemesters, 3);
    assert.equal(load15.avgCreditsPerSem, 7.0);

    // Out-of-bounds credit load (> 18) is rejected
    assert.throws(
      () => services.scenarioManager.run('STU-01', { changeType: 'CREDIT_LOAD', creditLoad: 21 }),
      /violates academic credit limits/i
    );
  });

  it('5. ADD_COURSE accounts for added course, transitive uncompleted prerequisites, and credit hours', () => {
    // Case A: Add CSE375 (Cloud Security & DevSecOps, 3 cr, prereq CSE261)
    const add375 = services.scenarioManager.run('STU-01', {
      changeType: 'ADD_COURSE',
      creditLoad: 12,
      addCourse: 'CSE375'
    });
    assert.equal(add375.projectedSemester, 'Spring-2028');
    assert.equal(add375.remainingSemesters, 3);
    assert.equal(add375.totalCredits, 24);
    assert.equal(add375.avgCreditsPerSem, 8.0);
    const term261 = add375.roadmap.findIndex(s => s.courseCodes.includes('CSE261'));
    const term375 = add375.roadmap.findIndex(s => s.courseCodes.includes('CSE375'));
    assert.ok(term261 >= 0 && term375 > term261, 'CSE375 must be scheduled after its prerequisite CSE261');

    // Case B: Add CSE415 (Deep Learning Architectures, 3 cr, prereq CSE361 -> CSE305)
    // Amir is in Software Systems, so CSE361 is NOT in his track requirements -> must auto-add BOTH CSE361 and CSE415 (+6 credits = 27 credits!)
    const add415 = services.scenarioManager.run('STU-01', {
      changeType: 'ADD_COURSE',
      creditLoad: 12,
      addCourse: 'CSE415'
    });
    assert.equal(add415.projectedSemester, 'Spring-2028');
    assert.equal(add415.remainingSemesters, 3);
    assert.equal(add415.totalCredits, 27);
    assert.equal(add415.avgCreditsPerSem, 9.0);
    const term305 = add415.roadmap.findIndex(s => s.courseCodes.includes('CSE305'));
    const term361 = add415.roadmap.findIndex(s => s.courseCodes.includes('CSE361'));
    const term415 = add415.roadmap.findIndex(s => s.courseCodes.includes('CSE415'));
    assert.ok(term305 >= 0 && term361 > term305 && term415 > term361, 'Transitive chain CSE305 -> CSE361 -> CSE415 must execute in strict semester order');

    // Case C: Reject already-completed or already-required courses
    assert.throws(
      () => services.scenarioManager.run('STU-01', { changeType: 'ADD_COURSE', creditLoad: 12, addCourse: 'CSE101' }),
      /already completed/i
    );
    assert.throws(
      () => services.scenarioManager.run('STU-01', { changeType: 'ADD_COURSE', creditLoad: 12, addCourse: 'CSE301' }),
      /already included in your remaining degree requirements/i
    );
  });

  it('6. Preserves original academic record and saved study plans (zero mutation)', async () => {
    const recordsBefore = JSON.stringify(services.recordManager.getRecords('STU-01'));
    const plansBefore = JSON.stringify(services.planValidationManager.getPlans('STU-01'));
    const profileBefore = JSON.stringify(services.profileManager.getProfile('STU-01'));

    // Run and save all scenario types via Express endpoints
    const s1 = await dispatchExpress('POST', '/api/scenarios', {
      token: studentToken,
      body: {
        studentId: 'STU-01',
        name: 'Retake CSE201 Scenario',
        input: { changeType: 'RETAKE_COURSE', creditLoad: 12, retakeCourse: 'CSE201' }
      }
    });
    const s2 = await dispatchExpress('POST', '/api/scenarios', {
      token: studentToken,
      body: {
        studentId: 'STU-01',
        name: 'Light Pace 6 Credits',
        input: { changeType: 'CREDIT_LOAD', creditLoad: 6 }
      }
    });
    const s3 = await dispatchExpress('POST', '/api/scenarios', {
      token: studentToken,
      body: {
        studentId: 'STU-01',
        name: 'Add Deep Learning CSE415',
        input: { changeType: 'ADD_COURSE', creditLoad: 12, addCourse: 'CSE415' }
      }
    });

    assert.equal(s1.status, 200);
    assert.equal(s2.status, 200);
    assert.equal(s3.status, 200);

    const recordsAfter = JSON.stringify(services.recordManager.getRecords('STU-01'));
    const plansAfter = JSON.stringify(services.planValidationManager.getPlans('STU-01'));
    const profileAfter = JSON.stringify(services.profileManager.getProfile('STU-01'));

    assert.equal(recordsAfter, recordsBefore, 'd2_course_records must remain untouched');
    assert.equal(plansAfter, plansBefore, 'd5_study_plans must remain untouched');
    assert.equal(profileAfter, profileBefore, 'd2_student_profiles must remain untouched');
  });

  it('7. Compare Selected with Baseline compares real calculated metrics and selects Best Match by priority', async () => {
    const listRes = await dispatchExpress('GET', '/api/scenarios/STU-01', { token: studentToken });
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.length, 3);

    const ids = listRes.body.map(s => s.scenarioId);

    // Priority 1: EARLIEST_GRADUATION
    // Candidates:
    // - Current Baseline Prediction: Spring-2028, 3 sems, 21 cr, 7.0 hrs/sem
    // - Retake CSE201 Scenario:      Fall-2028,   4 sems, 24 cr, 6.0 hrs/sem
    // - Light Pace 6 Credits:        Fall-2028,   4 sems, 21 cr, 5.3 hrs/sem
    // - Add Deep Learning CSE415:    Spring-2028, 3 sems, 27 cr, 9.0 hrs/sem
    // Earliest graduation tie-breaker selects Spring-2028 with lowest workload -> Current Baseline Prediction (7.0 < 9.0)
    const cmpEarliest = await dispatchExpress('POST', '/api/scenarios/compare', {
      token: studentToken,
      body: { studentId: 'STU-01', scenarioIds: ids, priority: 'EARLIEST_GRADUATION' }
    });
    assert.equal(cmpEarliest.status, 200);
    assert.equal(cmpEarliest.body.bestId, 'CURRENT_BASELINE');
    assert.equal(cmpEarliest.body.bestName, 'Current Baseline Prediction');

    const byName = Object.fromEntries(cmpEarliest.body.items.map(it => [it.name, it]));
    assert.equal(byName['Current Baseline Prediction'].avgCreditsPerSem, 7.0);
    assert.equal(byName['Retake CSE201 Scenario'].projectedSemester, 'Fall-2028');
    assert.equal(byName['Retake CSE201 Scenario'].avgCreditsPerSem, 6.0);
    assert.equal(byName['Light Pace 6 Credits'].projectedSemester, 'Fall-2028');
    assert.equal(byName['Light Pace 6 Credits'].avgCreditsPerSem, 5.3);
    assert.equal(byName['Add Deep Learning CSE415'].projectedSemester, 'Spring-2028');
    assert.equal(byName['Add Deep Learning CSE415'].avgCreditsPerSem, 9.0);

    // Priority 2: LIGHTER_LOAD -> must select 'Light Pace 6 Credits' (5.3 hrs/sem < 6.0 < 7.0 < 9.0)
    const cmpLighter = await dispatchExpress('POST', '/api/scenarios/compare', {
      token: studentToken,
      body: { studentId: 'STU-01', scenarioIds: ids, priority: 'LIGHTER_LOAD' }
    });
    assert.equal(cmpLighter.status, 200);
    assert.equal(cmpLighter.body.bestName, 'Light Pace 6 Credits');
    assert.ok(cmpLighter.body.items.find(i => i.name === 'Light Pace 6 Credits')?.isRecommended);
  });
});
