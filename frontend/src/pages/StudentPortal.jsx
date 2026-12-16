import React, { useEffect, useState } from 'react';
import { api } from '../api';

const TABS = [
  { id: 'progress',  label: 'Academic Progress' },
  { id: 'profile',   label: 'My Profile & Track' },
  { id: 'records',   label: 'Academic Records' },
  { id: 'offerings', label: 'Curriculum & Offerings' },
  { id: 'planner',   label: 'Generate Study Plan' },
  { id: 'myplans',   label: 'My Saved Plans' },
  { id: 'grad',      label: 'Graduation & Delays' },
  { id: 'whatif',    label: 'What-If Scenarios' },
  { id: 'inbox',     label: 'Notifications & Account' }
];

export default function StudentPortal({ user, onLogout }) {
  const studentId = user.studentId || 'STU-01';
  const [tab, setTab] = useState('progress');
  const [msg, setMsg] = useState(null);

  const [profile, setProfile] = useState(null);
  const [progress, setProgress] = useState(null);
  const [records, setRecords] = useState([]);
  const [catalog, setCatalog] = useState([]);
  const [program, setProgram] = useState(null);
  const [semesters, setSemesters] = useState([]);
  const [offeringsTerm, setOfferingsTerm] = useState('Spring-2027');
  const [offerings, setOfferings] = useState([]);
  const [savedPlans, setSavedPlans] = useState([]);
  const [gradInfo, setGradInfo] = useState(null);
  const [scenarios, setScenarios] = useState([]);
  const [inbox, setInbox] = useState([]);

  // Form states
  const [editPhone, setEditPhone] = useState('');
  const [editTrack, setEditTrack] = useState('Software Systems');
  const [newRec, setNewRec] = useState({ courseCode: 'CSE261', semester: 'Fall-2026', grade: 'A-' });

  // Study Planner state
  const [targetLoad, setTargetLoad] = useState(12);
  const [prefCourse, setPrefCourse] = useState('');
  const [generatedDraft, setGeneratedDraft] = useState(null);
  const [planName, setPlanName] = useState('My Semester Plan');
  const [alternatives, setAlternatives] = useState([]);

  // Saved plan inline edit state
  const [editingPlanId, setEditingPlanId] = useState(null);
  const [addCourseToPlan, setAddCourseToPlan] = useState({ semIdx: 0, code: 'CSE375' });

  // What-If Scenario state
  const [scnInput, setScnInput] = useState({
    changeType: 'RETAKE_COURSE',
    creditLoad: 12,
    addCourse: 'CSE375',
    retakeCourse: 'CSE201',
    newTrack: 'AI & Data Science'
  });
  const [scnName, setScnName] = useState('Retake CSE201');
  const [scnResult, setScnResult] = useState(null);
  const [selectedScnIds, setSelectedScnIds] = useState([]);
  const [cmpPriority, setCmpPriority] = useState('EARLIEST_GRADUATION');
  const [cmpResult, setCmpResult] = useState(null);

  // Password change
  const [pwForm, setPwForm] = useState({ oldPassword: '', newPassword: '' });

  const notify = (text, isErr = false) => setMsg({ text, isErr });

  async function refreshAll() {
    try {
      const [prof, prog, recs, cat, prg, semRes, plans, grad, scns, inb] = await Promise.all([
        api.get(`/api/student/${studentId}/profile`),
        api.get(`/api/student/${studentId}/progress`),
        api.get(`/api/student/${studentId}/records`),
        api.get('/api/catalog/courses'),
        api.get('/api/requirements/program/CSE-BSC'),
        api.get('/api/admin/semesters'),
        api.get(`/api/planning/plans/${studentId}`),
        api.get(`/api/graduation/${studentId}`),
        api.get(`/api/scenarios/${studentId}`),
        api.get(`/api/notifications/inbox/${studentId}`)
      ]);
      setProfile(prof);
      setEditPhone(prof.phone || '');
      setEditTrack(prof.track || 'Software Systems');
      setProgress(prog);
      setRecords(recs);
      setCatalog(cat);
      setProgram(prg);
      setSemesters(semRes.semesters || []);
      setSavedPlans(plans);
      setGradInfo(grad);
      setScenarios(scns);
      setInbox(inb);

      // Keep scenario selectors aligned with the student's actual eligible courses & opposite track
      const passedCodes = new Set(recs.filter(r => r.grade !== 'F').map(r => r.course_code));
      const remainingCodes = new Set((prog?.remainingRequirements || []).map(r => r.code));
      const eligibleAdds = cat.filter(c => !passedCodes.has(c.code) && !remainingCodes.has(c.code));
      const sortedRetakes = [...recs].sort((a, b) => (a.grade === 'F' ? -1 : 1) - (b.grade === 'F' ? -1 : 1));
      const altTrack = prof.track === 'Software Systems' ? 'AI & Data Science' : 'Software Systems';

      setScnInput(prev => ({
        ...prev,
        retakeCourse: sortedRetakes.some(r => r.course_code === prev.retakeCourse)
          ? prev.retakeCourse
          : (sortedRetakes[0]?.course_code || ''),
        addCourse: eligibleAdds.some(c => c.code === prev.addCourse)
          ? prev.addCourse
          : (eligibleAdds[0]?.code || ''),
        newTrack: prev.newTrack || altTrack
      }));
    } catch (e) {
      notify(e.message, true);
    }
  }

  useEffect(() => { refreshAll(); }, [studentId]);

  useEffect(() => {
    api.get(`/api/requirements/offerings/${offeringsTerm}`)
      .then(setOfferings)
      .catch(() => setOfferings([]));
  }, [offeringsTerm]);

  const unreadCount = inbox.filter(n => n.unread).length;

  const passedCourseSet = new Set(records.filter(r => r.grade !== 'F').map(r => r.course_code));
  const remainingReqSet = new Set((progress?.remainingRequirements || []).map(r => r.code));
  const retakableCourses = [...records].sort((a, b) => {
    if ((a.grade === 'F') !== (b.grade === 'F')) return a.grade === 'F' ? -1 : 1;
    return a.course_code.localeCompare(b.course_code);
  });
  const addableCourses = catalog.filter(c => !passedCourseSet.has(c.code) && !remainingReqSet.has(c.code));

  const buildScenarioPayload = (inputObj = scnInput) => {
    const payload = {
      changeType: inputObj.changeType,
      creditLoad: Number(inputObj.creditLoad)
    };
    if (inputObj.changeType === 'RETAKE_COURSE') payload.retakeCourse = inputObj.retakeCourse;
    if (inputObj.changeType === 'ADD_COURSE') payload.addCourse = inputObj.addCourse;
    if (inputObj.changeType === 'CHANGE_TRACK') payload.newTrack = inputObj.newTrack;
    return payload;
  };

  const handleScenarioTypeChange = nextType => {
    const altTrack = profile?.track === 'Software Systems' ? 'AI & Data Science' : 'Software Systems';
    const nextRetake = retakableCourses.some(r => r.course_code === scnInput.retakeCourse)
      ? scnInput.retakeCourse
      : (retakableCourses[0]?.course_code || '');
    const nextAdd = addableCourses.some(c => c.code === scnInput.addCourse)
      ? scnInput.addCourse
      : (addableCourses[0]?.code || '');
    const nextLoad = nextType === 'CREDIT_LOAD' ? 6 : 12;

    const updated = {
      ...scnInput,
      changeType: nextType,
      creditLoad: nextLoad,
      retakeCourse: nextRetake,
      addCourse: nextAdd,
      newTrack: nextType === 'CHANGE_TRACK' ? altTrack : scnInput.newTrack
    };
    setScnInput(updated);
    setScnResult(null);

    if (nextType === 'CREDIT_LOAD') setScnName(`Credit Load (${nextLoad} hrs/sem)`);
    else if (nextType === 'RETAKE_COURSE') setScnName(`Retake ${nextRetake || 'Course'}`);
    else if (nextType === 'ADD_COURSE') setScnName(`Add Elective ${nextAdd || 'Course'}`);
    else if (nextType === 'CHANGE_TRACK') setScnName(`Switch Track to ${altTrack}`);
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-box">
          <span className="brand-badge">Student Portal</span>
          <h2 className="brand-title">DegreePath</h2>
          <div className="brand-sub">Alamein International University</div>
        </div>

        <nav className="nav-list">
          {TABS.map(t => (
            <button
              key={t.id}
              className={`nav-btn ${tab === t.id ? 'active' : ''}`}
              onClick={() => { setTab(t.id); setMsg(null); }}
            >
              <span>{t.label}</span>
              {t.id === 'inbox' && unreadCount > 0 && <span className="nav-pill">{unreadCount}</span>}
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="user-chip-name">{user.name}</div>
          <div className="user-chip-role">Student · {profile?.university_id || studentId}</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-outline btn-sm" style={{ flex: 1, justifyContent: 'center' }} onClick={onLogout}>
              Log Out
            </button>
          </div>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div>
            <h1>{TABS.find(t => t.id === tab)?.label}</h1>
            <div className="topbar-sub">
              {profile ? `${profile.programName} · Track: ${profile.track} · Expected Graduation: ${profile.expected_grad_semester}` : 'Loading profile...'}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            {gradInfo && (
              <span className={`badge ${gradInfo.delayed ? 'badge-err' : 'badge-ok'}`} style={{ fontSize: 12.5, padding: '5px 12px' }}>
                Graduation Status: {gradInfo.statusLabel} ({gradInfo.predictedSemester})
              </span>
            )}
            <a href="/prototype/index.html" target="_blank" rel="noreferrer" className="btn btn-outline btn-sm">
              UI Prototype
            </a>
          </div>
        </header>

        <main className="content-wrap">
          {msg && (
            <div className={`toast ${msg.isErr ? 'toast-err' : 'toast-ok'}`}>
              <span>{msg.text}</span>
              <button className="btn btn-sm btn-outline" onClick={() => setMsg(null)}>Dismiss</button>
            </div>
          )}

          {/* ==================== TAB 1: PROGRESS ==================== */}
          {tab === 'progress' && progress && (
            <>
              <div className="grid-4">
                <div className="stat-card green">
                  <div className="stat-label">Degree Completion</div>
                  <div className="stat-value">{progress.percentage}%</div>
                  <div className="stat-note">{progress.earnedCredits} of {progress.requiredCredits} credit hours</div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">Cumulative GPA</div>
                  <div className="stat-value">{progress.gpa}</div>
                  <div className="stat-note">4.00 grading scale</div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">Remaining Credits</div>
                  <div className="stat-value">{progress.remainingCredits} hrs</div>
                  <div className="stat-note">{progress.remainingRequirements.length} required/track courses left</div>
                </div>
                <div className={`stat-card ${gradInfo?.delayed ? 'crimson' : 'green'}`}>
                  <div className="stat-label">Predicted Graduation</div>
                  <div className="stat-value">{gradInfo?.predictedSemester || '-'}</div>
                  <div className="stat-note">{gradInfo?.statusLabel}</div>
                </div>
              </div>

              <div className="card">
                <h3>Degree Completion Progress</h3>
                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${progress.percentage}%` }} />
                </div>
                <div style={{ fontSize: 12.5, color: '#52627a' }}>
                  Completed {progress.completedRequirements.length} requirements · Remaining {progress.remainingRequirements.length} requirements
                </div>
              </div>

              {progress.failedCourses.length > 0 && (
                <div className="card" style={{ borderColor: '#fca5a5', background: '#fff5f5' }}>
                  <h3 style={{ color: '#991b1b' }}>Failed Courses Requiring Retake</h3>
                  <p style={{ margin: 0, fontSize: 13.5 }}>
                    You have an <strong>F</strong> grade in:{' '}
                    {progress.failedCourses.map(f => `${f.course_code} (${f.course_name || ''})`).join(', ')}. Use <strong>What-If Scenarios</strong> or <strong>Generate Study Plan</strong> to schedule a retake.
                  </p>
                </div>
              )}

              <div className="grid-2">
                <div className="card">
                  <h3>Completed Requirements ({progress.completedRequirements.length})</h3>
                  <table className="data-table">
                    <thead><tr><th>Code</th><th>Course Name</th><th>Type</th><th>Credits</th></tr></thead>
                    <tbody>
                      {progress.completedRequirements.map(c => (
                        <tr key={c.code}>
                          <td><strong>{c.code}</strong></td>
                          <td>{c.name}</td>
                          <td><span className="badge badge-ok">{c.req_type}</span></td>
                          <td>{c.credits}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="card">
                  <h3>Remaining Missing Requirements ({progress.remainingRequirements.length})</h3>
                  <table className="data-table">
                    <thead><tr><th>Code</th><th>Course Name</th><th>Type</th><th>Credits</th></tr></thead>
                    <tbody>
                      {progress.remainingRequirements.map(c => (
                        <tr key={c.code}>
                          <td><strong>{c.code}</strong></td>
                          <td>{c.name}</td>
                          <td><span className="badge badge-warn">{c.req_type}</span></td>
                          <td>{c.credits}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {/* ==================== TAB 2: PROFILE ==================== */}
          {tab === 'profile' && profile && (
            <div className="card">
              <h3>Student Profile &amp; Degree Program</h3>
              <div className="grid-3" style={{ marginTop: 12 }}>
                <div className="stat-card"><div className="stat-label">University ID</div><div className="stat-value" style={{ fontSize: 20 }}>{profile.university_id}</div></div>
                <div className="stat-card"><div className="stat-label">Degree Program</div><div className="stat-value" style={{ fontSize: 17 }}>{profile.programName}</div></div>
                <div className="stat-card"><div className="stat-label">Expected Graduation</div><div className="stat-value" style={{ fontSize: 20 }}>{profile.expected_grad_semester}</div></div>
              </div>

              <form
                onSubmit={async e => {
                  e.preventDefault();
                  try {
                    await api.put(`/api/student/${studentId}/profile`, { phone: editPhone, track: editTrack });
                    await refreshAll();
                    notify('Profile and academic track updated successfully!');
                  } catch (err) {
                    notify(err.message, true);
                  }
                }}
              >
                <div className="form-row">
                  <div className="field">
                    <label>Full Name</label>
                    <input value={profile.name} disabled />
                  </div>
                  <div className="field">
                    <label>University Email</label>
                    <input value={profile.email} disabled />
                  </div>
                </div>
                <div className="form-row">
                  <div className="field">
                    <label>Phone Number</label>
                    <input value={editPhone} onChange={e => setEditPhone(e.target.value)} placeholder="+20 100 ..." />
                  </div>
                  <div className="field">
                    <label>Academic Track</label>
                    <select value={editTrack} onChange={e => setEditTrack(e.target.value)}>
                      <option value="Software Systems">Software Systems</option>
                      <option value="AI & Data Science">AI &amp; Data Science</option>
                    </select>
                  </div>
                  <button type="submit" className="btn btn-primary">Save Profile Changes</button>
                </div>
              </form>
            </div>
          )}

          {/* ==================== TAB 3: RECORDS ==================== */}
          {tab === 'records' && (
            <>
              <div className="card">
                <h3>Add Completed Course to Academic Record</h3>
                <p style={{ marginTop: 0, fontSize: 13, color: '#52627a' }}>
                  Select a catalog course, the semester in which it was completed, and your earned grade to update your academic history and degree progress.
                </p>
                <form
                  className="form-row"
                  onSubmit={async e => {
                    e.preventDefault();
                    try {
                      await api.post(`/api/student/${studentId}/records`, newRec);
                      await refreshAll();
                      notify(`Saved ${newRec.courseCode} (${newRec.grade}) and recalculated academic progress!`);
                    } catch (err) {
                      notify(err.message, true);
                    }
                  }}
                >
                  <div className="field">
                    <label>Course</label>
                    <select value={newRec.courseCode} onChange={e => setNewRec({ ...newRec, courseCode: e.target.value })}>
                      {catalog.map(c => <option key={c.code} value={c.code}>{c.code} — {c.name}</option>)}
                    </select>
                  </div>
                  <div className="field">
                    <label>Semester Taken</label>
                    <select value={newRec.semester} onChange={e => setNewRec({ ...newRec, semester: e.target.value })}>
                      <option value="Fall-2025">Fall-2025</option>
                      <option value="Spring-2026">Spring-2026</option>
                      <option value="Fall-2026">Fall-2026</option>
                    </select>
                  </div>
                  <div className="field">
                    <label>Grade</label>
                    <select value={newRec.grade} onChange={e => setNewRec({ ...newRec, grade: e.target.value })}>
                      {['A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'D', 'F'].map(g => <option key={g} value={g}>{g}</option>)}
                    </select>
                  </div>
                  <button type="submit" className="btn btn-primary">Add / Save Record</button>
                </form>
              </div>

              <div className="card">
                <h3>Completed Course History ({records.length} courses)</h3>
                <table className="data-table">
                  <thead>
                    <tr><th>Code</th><th>Course Name</th><th>Semester</th><th>Credits</th><th>Grade</th><th>Update Grade</th></tr>
                  </thead>
                  <tbody>
                    {records.map(r => (
                      <tr key={r.course_code}>
                        <td><strong>{r.course_code}</strong></td>
                        <td>{r.course_name || r.course_code}</td>
                        <td>{r.semester}</td>
                        <td>{r.credits}</td>
                        <td>
                          <span className={`badge ${r.grade === 'F' ? 'badge-err' : 'badge-ok'}`}>{r.grade}</span>
                        </td>
                        <td>
                          <select
                            defaultValue={r.grade}
                            onChange={async e => {
                              try {
                                await api.put(`/api/student/${studentId}/records/${r.course_code}`, { grade: e.target.value });
                                await refreshAll();
                                notify(`Updated ${r.course_code} grade to ${e.target.value}`);
                              } catch (err) {
                                notify(err.message, true);
                              }
                            }}
                            style={{ padding: '4px 8px', borderRadius: 6 }}
                          >
                            {['A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'D', 'F'].map(g => <option key={g} value={g}>{g}</option>)}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* ==================== TAB 4: CURRICULUM & OFFERINGS ==================== */}
          {tab === 'offerings' && (
            <>
              <div className="card">
                <h3>Degree Program Requirements ({program?.name} · {program?.total_credits} Credit Hours)</h3>
                <table className="data-table">
                  <thead><tr><th>Code</th><th>Course Name</th><th>Category</th><th>Track</th><th>Credits</th><th>Prerequisites</th></tr></thead>
                  <tbody>
                    {(program?.requirements || []).map(r => {
                      const catItem = catalog.find(c => c.code === r.course_code);
                      return (
                        <tr key={`${r.course_code}-${r.track}`}>
                          <td><strong>{r.course_code}</strong></td>
                          <td>{r.name}</td>
                          <td><span className={`badge ${r.req_type === 'REQUIRED' ? 'badge-info' : 'badge-warn'}`}>{r.req_type}</span></td>
                          <td>{r.track}</td>
                          <td>{r.credits}</td>
                          <td>{(catItem?.prerequisites || []).join(', ') || 'None (Entry-level)'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                  <h3 style={{ margin: 0 }}>Semester Course Offerings &amp; Available Seats</h3>
                  <select value={offeringsTerm} onChange={e => setOfferingsTerm(e.target.value)} style={{ padding: '6px 12px', borderRadius: 7 }}>
                    {semesters.filter(s => s.term_order > 3).map(s => (
                      <option key={s.semester_id} value={s.semester_id}>{s.name} ({s.semester_id})</option>
                    ))}
                  </select>
                </div>
                <table className="data-table">
                  <thead><tr><th>Code</th><th>Course Name</th><th>Credits</th><th>Section &amp; Schedule</th><th>Instructor</th><th>Available Seats</th></tr></thead>
                  <tbody>
                    {offerings.map(c => (
                      <tr key={c.code}>
                        <td><strong>{c.code}</strong></td>
                        <td>{c.name}</td>
                        <td>{c.credits}</td>
                        <td>{c.sections[0] ? `Sec ${c.sections[0].section_num} · ${c.sections[0].schedule}` : 'TBA (Open Offering)'}</td>
                        <td>{c.sections[0]?.instructor || 'Faculty Staff'}</td>
                        <td>
                          {c.sections[0]
                            ? <span className="badge badge-ok">{c.sections[0].availableSeats} / {c.sections[0].capacity} free</span>
                            : <span className="badge badge-info">Open</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* ==================== TAB 5: GENERATE STUDY PLAN ==================== */}
          {tab === 'planner' && (
            <>
              <div className="card">
                <h3>Automatic Study Plan Generator</h3>
                <p style={{ marginTop: 0, fontSize: 13, color: '#52627a' }}>
                  Builds a semester-by-semester roadmap from your remaining degree requirements while respecting course prerequisites, semester offerings, and credit-hour limits.
                </p>
                <div className="form-row">
                  <div className="field">
                    <label>Target Credit Load / Semester</label>
                    <select value={targetLoad} onChange={e => setTargetLoad(Number(e.target.value))}>
                      <option value={9}>9 Credits / Semester (Light Pace)</option>
                      <option value={12}>12 Credits / Semester (Standard Pace)</option>
                      <option value={15}>15 Credits / Semester (Fast Pace)</option>
                      <option value={18}>18 Credits / Semester (Maximum Accelerated)</option>
                    </select>
                  </div>
                  <div className="field">
                    <label>Optional Preferred Elective</label>
                    <select value={prefCourse} onChange={e => setPrefCourse(e.target.value)}>
                      <option value="">None</option>
                      {catalog.map(c => <option key={c.code} value={c.code}>{c.code} — {c.name}</option>)}
                    </select>
                  </div>
                  <button
                    className="btn btn-primary"
                    onClick={async () => {
                      try {
                        const res = await api.post('/api/planning/generate', {
                          studentId,
                          targetLoad,
                          preferredCourses: prefCourse ? [prefCourse] : []
                        });
                        setGeneratedDraft(res);
                        notify(`Generated ${res.semesters.length}-semester study plan (${res.totalCredits} credits)!`);
                      } catch (err) {
                        notify(err.message, true);
                      }
                    }}
                  >
                    Generate Study Plan
                  </button>
                  <button
                    className="btn btn-outline"
                    onClick={async () => {
                      try {
                        const alts = await api.get(`/api/planning/alternatives/${studentId}`);
                        setAlternatives(alts);
                        notify(`Generated ${alts.length} valid alternative plan variants!`);
                      } catch (err) {
                        notify(err.message, true);
                      }
                    }}
                  >
                    Generate Alternatives
                  </button>
                </div>

                {generatedDraft && (
                  <div style={{ marginTop: 16, borderTop: '1px solid #e2e8f0', paddingTop: 16 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                      <div>
                        <strong>Generated Plan Summary:</strong> {generatedDraft.totalCredits} total credits across {generatedDraft.semesters.length} semesters · Credit limits: {generatedDraft.creditLimits.minCredits}–{generatedDraft.creditLimits.maxCredits} hrs/sem
                      </div>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <input
                          value={planName}
                          onChange={e => setPlanName(e.target.value)}
                          placeholder="Plan name"
                          style={{ padding: '6px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                        />
                        <button
                          className="btn btn-success"
                          onClick={async () => {
                            try {
                              await api.post('/api/planning/plans', {
                                studentId,
                                name: planName,
                                semesters: generatedDraft.semesters
                              });
                              await refreshAll();
                              notify('Study plan validated and saved! View it in "My Saved Plans".');
                            } catch (err) {
                              notify(err.message, true);
                            }
                          }}
                        >
                          Save Plan
                        </button>
                      </div>
                    </div>

                    {generatedDraft.excludedNotes?.length > 0 && (
                      <div className="toast toast-err" style={{ marginTop: 10 }}>
                        Preferred course note: {generatedDraft.excludedNotes.map(n => `${n.code} (${n.reason})`).join(', ')}
                      </div>
                    )}

                    <div className="sem-grid">
                      {generatedDraft.semesters.map(s => (
                        <div key={s.semesterId} className="sem-box">
                          <div className="sem-box-hdr">
                            <span>{s.semesterId}</span>
                            <span>{s.credits} hrs</span>
                          </div>
                          {(s.courseDetails || []).map(c => (
                            <div key={c.code} className="course-tag">
                              <span><strong>{c.code}</strong> {c.name}</span>
                              <span>{c.credits} cr</span>
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {alternatives.length > 0 && (
                <div className="card">
                  <h3>Alternative Study Plan Variants</h3>
                  {alternatives.map((alt, i) => (
                    <div key={i} style={{ padding: 14, border: '1px solid #dbe3ef', borderRadius: 9, marginBottom: 12 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                          <strong>{alt.variantName}</strong> — {alt.semesters.length} semesters ({alt.totalCredits} total credits · finishes {alt.semesters[alt.semesters.length - 1]?.semesterId})
                        </div>
                        <button
                          className="btn btn-primary btn-sm"
                          onClick={async () => {
                            try {
                              await api.post('/api/planning/plans', {
                                studentId,
                                name: alt.variantName,
                                semesters: alt.semesters
                              });
                              await refreshAll();
                              notify(`Saved alternative "${alt.variantName}" to My Saved Plans!`);
                            } catch (err) {
                              notify(err.message, true);
                            }
                          }}
                        >
                          Save This Alternative
                        </button>
                      </div>
                      <div className="sem-grid">
                        {alt.semesters.map(s => (
                          <div key={s.semesterId} className="sem-box">
                            <div className="sem-box-hdr"><span>{s.semesterId}</span><span>{s.credits} hrs</span></div>
                            {s.courses.map(code => <div key={code} className="course-tag"><strong>{code}</strong><span>3 cr</span></div>)}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {/* ==================== TAB 6: MY SAVED PLANS ==================== */}
          {tab === 'myplans' && (
            <div className="card">
              <h3>My Saved Study Plans</h3>
              {savedPlans.length === 0 && <p>No saved study plans yet. Generate and save one in Generate Study Plan.</p>}
              {savedPlans.map(plan => {
                const isLocked = plan.status === 'SUBMITTED';
                const isEditing = editingPlanId === plan.planId;
                return (
                  <div key={plan.planId} style={{ border: '1px solid #cbd5e1', borderRadius: 10, padding: 16, marginBottom: 16 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <div>
                        <strong style={{ fontSize: 15 }}>{plan.name}</strong>{' '}
                        <span className={`badge ${plan.status === 'APPROVED' ? 'badge-ok' : plan.status === 'REJECTED' ? 'badge-err' : plan.status === 'SUBMITTED' ? 'badge-info' : 'badge-warn'}`}>
                          {plan.status}
                        </span>
                        <div style={{ fontSize: 12.5, color: '#52627a', marginTop: 3 }}>
                          Plan ID: {plan.planId} · Total Planned Credits: {plan.totalCredits} hrs · Semesters: {plan.semesters.length}
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: 8 }}>
                        {!isLocked && (
                          <>
                            <button className="btn btn-outline btn-sm" onClick={() => setEditingPlanId(isEditing ? null : plan.planId)}>
                              {isEditing ? 'Done Editing' : 'Edit Courses'}
                            </button>
                            <button
                              className="btn btn-primary btn-sm"
                              onClick={async () => {
                                try {
                                  await api.post(`/api/planning/plans/${plan.planId}/submit`);
                                  await refreshAll();
                                  notify(`Plan "${plan.name}" submitted to your Academic Advisor! Editing is locked until your advisor reviews it.`);
                                } catch (err) {
                                  notify(err.message, true);
                                }
                              }}
                            >
                              Submit to Advisor
                            </button>
                            <button
                              className="btn btn-crimson btn-sm"
                              onClick={async () => {
                                try {
                                  await api.del(`/api/planning/plans/${plan.planId}`);
                                  await refreshAll();
                                  notify('Deleted study plan.');
                                } catch (err) {
                                  notify(err.message, true);
                                }
                              }}
                            >
                              Delete
                            </button>
                          </>
                        )}
                        {isLocked && <span className="badge badge-info">Locked pending Advisor review</span>}
                      </div>
                    </div>

                    {plan.rejectionReason && (
                      <div className="toast toast-err" style={{ marginTop: 10, marginBottom: 6 }}>
                        Advisor Rejection Reason: {plan.rejectionReason}
                      </div>
                    )}

                    {plan.feedback?.length > 0 && (
                      <div style={{ marginTop: 10, background: '#eff6ff', padding: '8px 12px', borderRadius: 7, fontSize: 12.5 }}>
                        <strong>Advisor Feedback:</strong>
                        {plan.feedback.map(f => <div key={f.feedback_id}>• "{f.comment}" ({f.created_at.slice(0, 10)})</div>)}
                      </div>
                    )}

                    {isEditing && !isLocked && (
                      <div className="form-row" style={{ marginTop: 12, background: '#f8fafc', padding: 10, borderRadius: 8 }}>
                        <div className="field">
                          <label>Target Semester</label>
                          <select value={addCourseToPlan.semIdx} onChange={e => setAddCourseToPlan({ ...addCourseToPlan, semIdx: Number(e.target.value) })}>
                            {plan.semesters.map((s, idx) => <option key={s.semesterId} value={idx}>{s.semesterId}</option>)}
                          </select>
                        </div>
                        <div className="field">
                          <label>Add Course (Auto-revalidates prerequisites &amp; credit limits)</label>
                          <select value={addCourseToPlan.code} onChange={e => setAddCourseToPlan({ ...addCourseToPlan, code: e.target.value })}>
                            {catalog.map(c => <option key={c.code} value={c.code}>{c.code} — {c.name}</option>)}
                          </select>
                        </div>
                        <button
                          className="btn btn-primary btn-sm"
                          onClick={async () => {
                            const copy = plan.semesters.map((s, idx) => idx === addCourseToPlan.semIdx
                              ? { ...s, courses: [...new Set([...s.courses, addCourseToPlan.code])] }
                              : s);
                            try {
                              await api.put(`/api/planning/plans/${plan.planId}`, { semesters: copy });
                              await refreshAll();
                              notify(`Added ${addCourseToPlan.code} and revalidated prerequisites & credit limits!`);
                            } catch (err) {
                              notify(err.message, true);
                            }
                          }}
                        >
                          Add &amp; Revalidate
                        </button>
                      </div>
                    )}

                    <div className="sem-grid">
                      {plan.semesters.map((s, sIdx) => (
                        <div key={s.semesterId} className="sem-box">
                          <div className="sem-box-hdr"><span>{s.semesterId}</span><span>{s.credits} hrs</span></div>
                          {(s.courseDetails || []).map(c => (
                            <div key={c.code} className="course-tag">
                              <span><strong>{c.code}</strong> {c.name}</span>
                              {isEditing && !isLocked ? (
                                <button
                                  className="btn btn-sm btn-outline"
                                  style={{ padding: '1px 6px', color: '#b91c1c' }}
                                  onClick={async () => {
                                    const copy = plan.semesters.map((sem, idx) => idx === sIdx
                                      ? { ...sem, courses: sem.courses.filter(x => x !== c.code) }
                                      : sem).filter(sem => sem.courses.length > 0);
                                    try {
                                      await api.put(`/api/planning/plans/${plan.planId}`, { semesters: copy });
                                      await refreshAll();
                                      notify(`Removed ${c.code} and revalidated plan!`);
                                    } catch (err) {
                                      notify(err.message, true);
                                    }
                                  }}
                                >
                                  ✕
                                </button>
                              ) : <span>{c.credits} cr</span>}
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* ==================== TAB 7: GRADUATION & DELAYS ==================== */}
          {tab === 'grad' && gradInfo && (
            <>
              <div className="grid-4">
                <div className="stat-card"><div className="stat-label">Expected Graduation</div><div className="stat-value">{gradInfo.expectedSemester}</div></div>
                <div className={`stat-card ${gradInfo.delayed ? 'crimson' : 'green'}`}>
                  <div className="stat-label">Predicted Graduation</div>
                  <div className="stat-value">{gradInfo.predictedSemester}</div>
                </div>
                <div className="stat-card"><div className="stat-label">Remaining Semesters</div><div className="stat-value">{gradInfo.remainingSemesters}</div></div>
                <div className={`stat-card ${gradInfo.delayed ? 'crimson' : 'green'}`}>
                  <div className="stat-label">Graduation Status</div>
                  <div className="stat-value" style={{ fontSize: 19 }}>{gradInfo.statusLabel}</div>
                </div>
              </div>

              <div className="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h3>Graduation Delay Analysis</h3>
                  <button className="btn btn-primary btn-sm" onClick={refreshAll}>Re-run Simulation</button>
                </div>
                {gradInfo.reasons.length === 0 ? (
                  <div className="toast toast-ok" style={{ marginBottom: 0 }}>
                    On Track! No failed courses, blocked prerequisite chains, or low-credit-pace delays detected.
                  </div>
                ) : (
                  gradInfo.reasons.map((r, i) => (
                    <div key={i} className="toast toast-err" style={{ marginBottom: 8 }}>
                      <span><strong>[{r.category}]</strong> {r.explanation}</span>
                    </div>
                  ))
                )}
              </div>

              <div className="card">
                <h3>Simulated Remaining Semesters to Graduation</h3>
                <div className="sem-grid">
                  {gradInfo.roadmap.map(sem => (
                    <div key={sem.term} className="sem-box">
                      <div className="sem-box-hdr"><span>{sem.termName}</span><span>{sem.credits} hrs</span></div>
                      {sem.courses.map(c => (
                        <div key={c.code} className="course-tag">
                          <span><strong>{c.code}</strong> {c.name}</span>
                          <span>{c.credits} cr</span>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* ==================== TAB 8: WHAT-IF SCENARIOS & COMPARISON ==================== */}
          {tab === 'whatif' && (
            <>
              <div className="card">
                <h3>Run Hypothetical What-If Scenario</h3>
                <p style={{ marginTop: 0, fontSize: 13, color: '#52627a' }}>
                  Runs on an isolated copy of your academic record — your real courses, grades, and saved plans are never modified.
                </p>
                <div className="form-row">
                  <div className="field">
                    <label>Scenario Type</label>
                    <select value={scnInput.changeType} onChange={e => handleScenarioTypeChange(e.target.value)}>
                      <option value="CREDIT_LOAD">Change Semester Credit Load</option>
                      <option value="RETAKE_COURSE">Retake Failed / Completed Course</option>
                      <option value="ADD_COURSE">Add Extra Elective Course</option>
                      <option value="CHANGE_TRACK">Switch Academic Track</option>
                    </select>
                  </div>

                  <div className="field">
                    <label>Target Credit Load / Sem</label>
                    <input
                      type="number"
                      min={3}
                      max={18}
                      step={3}
                      value={scnInput.creditLoad}
                      onChange={e => {
                        const val = Number(e.target.value);
                        setScnInput({ ...scnInput, creditLoad: val });
                        setScnResult(null);
                        if (scnInput.changeType === 'CREDIT_LOAD') {
                          setScnName(`Credit Load (${val} hrs/sem)`);
                        }
                      }}
                    />
                  </div>

                  {scnInput.changeType === 'RETAKE_COURSE' && (
                    <div className="field">
                      <label>Course to Retake</label>
                      <select
                        value={scnInput.retakeCourse}
                        onChange={e => {
                          const code = e.target.value;
                          setScnInput({ ...scnInput, retakeCourse: code });
                          setScnResult(null);
                          setScnName(`Retake ${code}`);
                        }}
                      >
                        {retakableCourses.length === 0 && <option value="">No recorded courses available</option>}
                        {retakableCourses.map(r => (
                          <option key={r.course_code} value={r.course_code}>
                            {r.course_code} — {r.course_name || r.course_code} (Grade: {r.grade})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {scnInput.changeType === 'ADD_COURSE' && (
                    <div className="field">
                      <label>Extra Elective Course to Add</label>
                      <select
                        value={scnInput.addCourse}
                        onChange={e => {
                          const code = e.target.value;
                          setScnInput({ ...scnInput, addCourse: code });
                          setScnResult(null);
                          setScnName(`Add Elective ${code}`);
                        }}
                      >
                        {addableCourses.length === 0 && <option value="">No extra elective courses available</option>}
                        {addableCourses.map(c => (
                          <option key={c.code} value={c.code}>
                            {c.code} — {c.name} ({c.credits} cr{c.prerequisites?.length ? ` · Prereq: ${c.prerequisites.join(', ')}` : ''})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {scnInput.changeType === 'CHANGE_TRACK' && (
                    <div className="field">
                      <label>Hypothetical Track</label>
                      <select
                        value={scnInput.newTrack}
                        onChange={e => {
                          const trk = e.target.value;
                          setScnInput({ ...scnInput, newTrack: trk });
                          setScnResult(null);
                          setScnName(`Switch Track to ${trk}`);
                        }}
                      >
                        <option value="Software Systems">Software Systems</option>
                        <option value="AI & Data Science">AI &amp; Data Science</option>
                      </select>
                    </div>
                  )}

                  <button
                    className="btn btn-primary"
                    onClick={async () => {
                      try {
                        const payload = buildScenarioPayload();
                        const res = await api.post('/api/scenarios/run', { studentId, input: payload });
                        setScnResult(res);
                        notify(`Scenario simulated: ${res.impactSummary}`);
                      } catch (err) {
                        notify(err.message, true);
                      }
                    }}
                  >
                    Run Scenario
                  </button>
                </div>

                {scnResult && (
                  <div style={{ marginTop: 14, padding: 14, background: '#f8fafc', borderRadius: 9, border: '1px solid #cbd5e1' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                      <div>
                        <strong>Baseline Graduation:</strong> {scnResult.baselineSemester} ({scnResult.baselineRemainingSemesters} sem · {scnResult.baselineTotalCredits} cr · avg {scnResult.baselineAvgCreditsPerSem} hrs/sem) →{' '}
                        <strong>Scenario Graduation:</strong> {scnResult.projectedSemester}
                        <div style={{ fontSize: 12.5, color: '#334155', marginTop: 4 }}>
                          {scnResult.impactSummary}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <input
                          value={scnName}
                          onChange={e => setScnName(e.target.value)}
                          placeholder="Scenario name"
                          style={{ padding: '6px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                        />
                        <button
                          className="btn btn-success btn-sm"
                          onClick={async () => {
                            try {
                              await api.post('/api/scenarios', {
                                studentId,
                                name: scnName,
                                input: scnResult.input || buildScenarioPayload()
                              });
                              setCmpResult(null);
                              await refreshAll();
                              notify('Saved scenario to your account!');
                            } catch (err) {
                              notify(err.message, true);
                            }
                          }}
                        >
                          Save Scenario
                        </button>
                      </div>
                    </div>

                    <div className="grid-4" style={{ marginTop: 12 }}>
                      <div className="stat-card">
                        <div className="stat-label">Projected Graduation</div>
                        <div className="stat-value" style={{ fontSize: 18 }}>{scnResult.projectedSemester}</div>
                        <div className="stat-note">Baseline: {scnResult.baselineSemester}</div>
                      </div>
                      <div className="stat-card">
                        <div className="stat-label">Remaining Semesters</div>
                        <div className="stat-value" style={{ fontSize: 18 }}>{scnResult.remainingSemesters}</div>
                        <div className="stat-note">Baseline: {scnResult.baselineRemainingSemesters}</div>
                      </div>
                      <div className="stat-card">
                        <div className="stat-label">Total Planned Credits</div>
                        <div className="stat-value" style={{ fontSize: 18 }}>{scnResult.totalCredits} hrs</div>
                        <div className="stat-note">Baseline: {scnResult.baselineTotalCredits} hrs</div>
                      </div>
                      <div className="stat-card">
                        <div className="stat-label">Average Load</div>
                        <div className="stat-value" style={{ fontSize: 18 }}>{scnResult.avgCreditsPerSem} hrs/sem</div>
                        <div className="stat-note">Peak semester: {scnResult.maxSemesterCredits} hrs</div>
                      </div>
                    </div>

                    {scnResult.roadmap?.length > 0 && (
                      <div className="sem-grid" style={{ marginTop: 12 }}>
                        {scnResult.roadmap.map(sem => (
                          <div key={sem.term} className="sem-box">
                            <div className="sem-box-hdr">
                              <span>{sem.termName}</span>
                              <span>{sem.credits} hrs</span>
                            </div>
                            {(sem.courses || []).map(c => (
                              <div key={c.code} className="course-tag">
                                <span>
                                  <strong>{c.code}</strong> {c.name}
                                  {c.isRetake && <span className="badge badge-warn" style={{ marginLeft: 6 }}>Retake</span>}
                                  {c.isExtra && <span className="badge badge-info" style={{ marginLeft: 6 }}>Added</span>}
                                  {c.addedAsPrereqFor && <span className="badge badge-info" style={{ marginLeft: 6 }}>Prereq for {c.addedAsPrereqFor}</span>}
                                </span>
                                <span>{c.credits} cr</span>
                              </div>
                            ))}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="card">
                <h3>Compare Saved Scenarios Side by Side</h3>
                <div className="form-row">
                  <div className="field">
                    <label>Comparison Priority</label>
                    <select value={cmpPriority} onChange={e => setCmpPriority(e.target.value)}>
                      <option value="EARLIEST_GRADUATION">Graduate Earlier (Minimum Semesters)</option>
                      <option value="LIGHTER_LOAD">Lighter Semester Credit Workload</option>
                    </select>
                  </div>
                  <button
                    className="btn btn-primary"
                    onClick={async () => {
                      try {
                        const ids = selectedScnIds.length > 0 ? selectedScnIds : scenarios.map(s => s.scenarioId);
                        const res = await api.post('/api/scenarios/compare', { studentId, scenarioIds: ids, priority: cmpPriority });
                        setCmpResult(res);
                      } catch (err) {
                        notify(err.message, true);
                      }
                    }}
                  >
                    Compare Selected with Baseline
                  </button>
                </div>

                <table className="data-table">
                  <thead><tr><th>Select</th><th>Scenario Name</th><th>Type</th><th>Projected Graduation</th><th>Semesters</th><th>Total Credits</th><th>Avg Credits/Sem</th><th>Action</th></tr></thead>
                  <tbody>
                    {scenarios.length === 0 && (
                      <tr><td colSpan={8} style={{ textAlign: 'center', color: '#64748b' }}>No saved scenarios yet. Run a scenario above and click Save Scenario to compare it against your baseline plan.</td></tr>
                    )}
                    {scenarios.map(s => (
                      <tr key={s.scenarioId}>
                        <td>
                          <input
                            type="checkbox"
                            checked={selectedScnIds.includes(s.scenarioId)}
                            onChange={e => setSelectedScnIds(prev => e.target.checked ? [...prev, s.scenarioId] : prev.filter(x => x !== s.scenarioId))}
                          />
                        </td>
                        <td><strong>{s.name}</strong></td>
                        <td>{s.changeType}</td>
                        <td>{s.projectedSemester}</td>
                        <td>{s.remainingSemesters}</td>
                        <td>{s.totalCredits} hrs</td>
                        <td>{s.avgCreditsPerSem} hrs/sem</td>
                        <td>
                          <button
                            className="btn btn-crimson btn-sm"
                            onClick={async () => {
                              await api.del(`/api/scenarios/${s.scenarioId}`);
                              setSelectedScnIds(prev => prev.filter(x => x !== s.scenarioId));
                              setCmpResult(null);
                              await refreshAll();
                            }}
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {cmpResult && (
                  <div style={{ marginTop: 16 }}>
                    <div className="toast toast-ok">
                      <span>Recommended Best Match: <strong>{cmpResult.bestName}</strong> — {cmpResult.explanation}</span>
                    </div>
                    <div className="grid-3">
                      {cmpResult.items.map(it => (
                        <div key={it.id} className="stat-card" style={{ borderLeftColor: it.isRecommended ? '#16a34a' : '#94a3b8', background: it.isRecommended ? '#f0fdf4' : '#fff' }}>
                          <div className="stat-label">{it.isRecommended ? '★ BEST MATCH' : 'ALTERNATIVE'}</div>
                          <div style={{ fontWeight: 700, fontSize: 15, marginTop: 4 }}>{it.name}</div>
                          <div style={{ fontSize: 13, marginTop: 6, lineHeight: 1.55 }}>
                            Graduation: <strong>{it.projectedSemester}</strong><br />
                            Remaining Semesters: <strong>{it.remainingSemesters}</strong><br />
                            Total Planned Credits: <strong>{it.totalCredits} hrs</strong><br />
                            Average Load: <strong>{it.avgCreditsPerSem} hrs/sem</strong> (Peak: {it.maxSemesterCredits} hrs)
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {/* ==================== TAB 9: INBOX & PASSWORD ==================== */}
          {tab === 'inbox' && (
            <div className="grid-2">
              <div className="card">
                <h3>Notifications Inbox — Alerts, Decisions &amp; Feedback</h3>
                {inbox.length === 0 && <p>No notifications yet.</p>}
                {inbox.map(n => (
                  <div key={n.notification_id} style={{ padding: 12, border: '1px solid #dbe3ef', borderRadius: 8, marginBottom: 10, background: n.unread ? '#eff6ff' : '#fff' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong>{n.subject}</strong>
                      {n.unread ? (
                        <button
                          className="btn btn-primary btn-sm"
                          onClick={async () => {
                            await api.put(`/api/notifications/inbox/${n.notification_id}/read`);
                            await refreshAll();
                          }}
                        >
                          Mark Read
                        </button>
                      ) : <span className="badge badge-ok">Read</span>}
                    </div>
                    <p style={{ margin: '6px 0', fontSize: 13 }}>{n.body}</p>
                    <div style={{ fontSize: 11.5, color: '#64748b' }}>
                      Sent: {n.sent_at.slice(0, 19).replace('T', ' ')} · Email Delivery: {n.delivery_status}
                    </div>
                  </div>
                ))}
              </div>

              <div className="card">
                <h3>Change Account Password</h3>
                <form
                  onSubmit={async e => {
                    e.preventDefault();
                    try {
                      await api.put('/api/auth/password', pwForm);
                      setPwForm({ oldPassword: '', newPassword: '' });
                      notify('Password updated successfully!');
                    } catch (err) {
                      notify(err.message, true);
                    }
                  }}
                >
                  <div className="field" style={{ marginBottom: 12 }}>
                    <label>Current Password</label>
                    <input type="password" value={pwForm.oldPassword} onChange={e => setPwForm({ ...pwForm, oldPassword: e.target.value })} required />
                  </div>
                  <div className="field" style={{ marginBottom: 14 }}>
                    <label>New Password (min 6 chars)</label>
                    <input type="password" value={pwForm.newPassword} onChange={e => setPwForm({ ...pwForm, newPassword: e.target.value })} required />
                  </div>
                  <button type="submit" className="btn btn-primary">Save New Password</button>
                </form>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
