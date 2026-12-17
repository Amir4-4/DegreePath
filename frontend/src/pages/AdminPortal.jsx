import React, { useEffect, useState } from 'react';
import { api, getToken } from '../api';

const TABS = [
  { id: 'catalog',   label: 'Catalog & Prerequisites' },
  { id: 'reqs',      label: 'Degree Requirements & Sections' },
  { id: 'users',     label: 'Users & Grade Fixes' },
  { id: 'rules',     label: 'Academic Rules' },
  { id: 'semesters', label: 'Semesters & Dates' },
  { id: 'reports',   label: 'Reports & Export' },
  { id: 'live_db',   label: 'Database Inspector' }
];

export default function AdminPortal({ user, onLogout }) {
  const [tab, setTab] = useState('catalog');
  const [msg, setMsg] = useState(null);

  const [courses, setCourses] = useState([]);
  const [program, setProgram] = useState(null);
  const [semesters, setSemesters] = useState([]);
  const [selectedSem, setSelectedSem] = useState('Spring-2027');
  const [offerings, setOfferings] = useState([]);
  const [users, setUsers] = useState([]);
  const [students, setStudents] = useState([]);
  const [rulesData, setRulesData] = useState({ rules: [], audits: [] });
  const [report, setReport] = useState(null);
  const [dbSnap, setDbSnap] = useState(null);
  const [dbTable, setDbTable] = useState('d2_course_records');

  // Forms
  const [courseForm, setCourseForm] = useState({ code: 'CSE385', name: 'Cloud Native Microservices', description: 'Docker, Kubernetes and service meshes', credits: 3, department: 'CSE' });
  const [prereqTarget, setPrereqTarget] = useState('CSE301');
  const [prereqInput, setPrereqInput] = useState('CSE201');

  const [reqForm, setReqForm] = useState({ courseCode: 'CSE375', reqType: 'ELECTIVE', track: 'Software Systems' });
  const [secForm, setSecForm] = useState({ courseCode: 'CSE251', semesterId: 'Spring-2027', sectionNum: '02', schedule: 'Thu 10:00-13:00', instructor: 'Dr. Amr Zaki', capacity: 35 });

  const [userForm, setUserForm] = useState({ name: '', email: '', role: 'STUDENT', track: 'Software Systems' });
  const [gradeFix, setGradeFix] = useState({ studentId: 'STU-02', courseCode: 'CSE201', semester: 'Fall-2026', grade: 'B+' });
  const [pwForm, setPwForm] = useState({ oldPassword: '', newPassword: '' });

  const [semForm, setSemForm] = useState({ semesterId: 'Fall-2029', name: 'Fall 2029', startDate: '2029-09-22', endDate: '2030-01-16', regOpens: '2029-09-01', regCloses: '2029-09-20' });
  const [rptFilter, setRptFilter] = useState({ track: 'ALL', semesterId: 'ALL' });

  const notify = (text, isErr = false) => setMsg({ text, isErr });

  async function refreshAll() {
    try {
      const [cat, prg, sems, usrs, stus, rls] = await Promise.all([
        api.get('/api/catalog/courses'),
        api.get('/api/requirements/program/CSE-BSC'),
        api.get('/api/admin/semesters'),
        api.get('/api/admin/users'),
        api.get('/api/admin/students'),
        api.get('/api/admin/rules')
      ]);
      setCourses(cat);
      setProgram(prg);
      setSemesters(sems.semesters || []);
      setUsers(usrs);
      setStudents(stus);
      setRulesData(rls);
    } catch (e) {
      notify(e.message, true);
    }
  }

  useEffect(() => { refreshAll(); }, []);

  useEffect(() => {
    api.get(`/api/requirements/offerings/${selectedSem}`).then(setOfferings).catch(() => {});
  }, [selectedSem]);

  async function loadDbInspector(tbl = dbTable) {
    try {
      const snap = await api.get(`/api/db/inspect?table=${tbl}`);
      setDbSnap(snap);
    } catch (e) {
      notify(e.message, true);
    }
  }

  useEffect(() => {
    if (tab === 'live_db') loadDbInspector(dbTable);
  }, [tab, dbTable]);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-box">
          <span className="brand-badge">Admin Portal</span>
          <h2 className="brand-title">DegreePath</h2>
          <div className="brand-sub">University Administration</div>
        </div>

        <nav className="nav-list">
          {TABS.map(t => (
            <button
              key={t.id}
              className={`nav-btn ${tab === t.id ? 'active' : ''}`}
              onClick={() => { setTab(t.id); setMsg(null); }}
            >
              <span>{t.label}</span>
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="user-chip-name">{user.name}</div>
          <div className="user-chip-role">Administrator · {user.email}</div>
          <button className="btn btn-outline btn-sm" style={{ width: '100%', justifyContent: 'center' }} onClick={onLogout}>
            Log Out
          </button>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar no-print">
          <div>
            <h1>{TABS.find(t => t.id === tab)?.label}</h1>
            <div className="topbar-sub">Alamein International University · Curriculum, Academic Rules &amp; Institutional Reporting</div>
          </div>
          <a href="/prototype/index.html" target="_blank" rel="noreferrer" className="btn btn-outline btn-sm">
            UI Prototype
          </a>
        </header>

        <main className="content-wrap">
          {msg && (
            <div className={`toast no-print ${msg.isErr ? 'toast-err' : 'toast-ok'}`}>
              <span>{msg.text}</span>
              <button className="btn btn-sm btn-outline" onClick={() => setMsg(null)}>Dismiss</button>
            </div>
          )}

          {/* ==================== TAB 1: CATALOG & PREREQUISITES ==================== */}
          {tab === 'catalog' && (
            <>
              <div className="grid-2">
                <div className="card">
                  <h3>Add New Course to Catalog</h3>
                  <form
                    onSubmit={async e => {
                      e.preventDefault();
                      try {
                        await api.post('/api/catalog/courses', courseForm);
                        await refreshAll();
                        notify(`Added course ${courseForm.code} to the Course Catalog!`);
                      } catch (err) {
                        notify(err.message, true);
                      }
                    }}
                  >
                    <div className="form-row">
                      <div className="field"><label>Code</label><input value={courseForm.code} onChange={e => setCourseForm({ ...courseForm, code: e.target.value })} required /></div>
                      <div className="field"><label>Department</label><input value={courseForm.department} onChange={e => setCourseForm({ ...courseForm, department: e.target.value })} required /></div>
                      <div className="field"><label>Credits</label><input type="number" value={courseForm.credits} onChange={e => setCourseForm({ ...courseForm, credits: Number(e.target.value) })} required /></div>
                    </div>
                    <div className="form-row">
                      <div className="field"><label>Course Name</label><input value={courseForm.name} onChange={e => setCourseForm({ ...courseForm, name: e.target.value })} required /></div>
                      <button type="submit" className="btn btn-primary">Add Course</button>
                    </div>
                  </form>
                </div>

                <div className="card">
                  <h3>Edit Course Prerequisites</h3>
                  <p style={{ marginTop: 0, fontSize: 12.5, color: '#52627a' }}>
                    Automatically prevents self-referencing courses and circular prerequisite chains before saving changes.
                  </p>
                  <form
                    onSubmit={async e => {
                      e.preventDefault();
                      const list = prereqInput.split(',').map(s => s.trim()).filter(Boolean);
                      try {
                        await api.put(`/api/catalog/courses/${prereqTarget}/prerequisites`, { prerequisites: list });
                        await refreshAll();
                        notify(`Saved prerequisites for ${prereqTarget}: [${list.join(', ') || 'None'}]`);
                      } catch (err) {
                        notify(err.message, true);
                      }
                    }}
                  >
                    <div className="form-row">
                      <div className="field">
                        <label>Target Course</label>
                        <select
                          value={prereqTarget}
                          onChange={e => {
                            const code = e.target.value;
                            setPrereqTarget(code);
                            const c = courses.find(x => x.code === code);
                            setPrereqInput((c?.prerequisites || []).join(', '));
                          }}
                        >
                          {courses.map(c => <option key={c.code} value={c.code}>{c.code} — {c.name}</option>)}
                        </select>
                      </div>
                      <div className="field">
                        <label>Prerequisite Codes (comma-separated)</label>
                        <input value={prereqInput} onChange={e => setPrereqInput(e.target.value)} placeholder="e.g. CSE201, MAT102" />
                      </div>
                      <button type="submit" className="btn btn-primary">Save Prerequisites</button>
                    </div>
                  </form>
                </div>
              </div>

              <div className="card">
                <h3>Course Catalog ({courses.length} courses)</h3>
                <table className="data-table">
                  <thead><tr><th>Code</th><th>Name</th><th>Dept</th><th>Credits</th><th>Prerequisites</th><th>Action</th></tr></thead>
                  <tbody>
                    {courses.map(c => (
                      <tr key={c.code}>
                        <td><strong>{c.code}</strong></td>
                        <td>{c.name}</td>
                        <td>{c.department}</td>
                        <td>{c.credits}</td>
                        <td>{c.prerequisites.join(', ') || '—'}</td>
                        <td>
                          <button
                            className="btn btn-crimson btn-sm"
                            onClick={async () => {
                              try {
                                await api.del(`/api/catalog/courses/${c.code}`);
                                await refreshAll();
                                notify(`Removed unused course ${c.code}`);
                              } catch (err) {
                                notify(err.message, true);
                              }
                            }}
                          >
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* ==================== TAB 2: REQUIREMENTS & SECTIONS ==================== */}
          {tab === 'reqs' && (
            <>
              <div className="grid-2">
                <div className="card">
                  <h3>Add Course to Degree Program</h3>
                  <form
                    className="form-row"
                    onSubmit={async e => {
                      e.preventDefault();
                      try {
                        await api.post('/api/requirements/program/CSE-BSC/courses', reqForm);
                        await refreshAll();
                        notify(`Added ${reqForm.courseCode} (${reqForm.reqType}) to ${program?.name || 'CSE-BSC'}`);
                      } catch (err) {
                        notify(err.message, true);
                      }
                    }}
                  >
                    <div className="field">
                      <label>Course</label>
                      <select value={reqForm.courseCode} onChange={e => setReqForm({ ...reqForm, courseCode: e.target.value })}>
                        {courses.map(c => <option key={c.code} value={c.code}>{c.code}</option>)}
                      </select>
                    </div>
                    <div className="field">
                      <label>Type</label>
                      <select value={reqForm.reqType} onChange={e => setReqForm({ ...reqForm, reqType: e.target.value })}>
                        <option value="REQUIRED">REQUIRED</option>
                        <option value="ELECTIVE">ELECTIVE</option>
                      </select>
                    </div>
                    <div className="field">
                      <label>Track</label>
                      <select value={reqForm.track} onChange={e => setReqForm({ ...reqForm, track: e.target.value })}>
                        <option value="ALL">ALL</option>
                        <option value="Software Systems">Software Systems</option>
                        <option value="AI & Data Science">AI &amp; Data Science</option>
                      </select>
                    </div>
                    <button type="submit" className="btn btn-primary">Save</button>
                  </form>
                </div>

                <div className="card">
                  <h3>Publish Section &amp; Schedule</h3>
                  <form
                    onSubmit={async e => {
                      e.preventDefault();
                      try {
                        await api.post('/api/requirements/sections', secForm);
                        const offs = await api.get(`/api/requirements/offerings/${selectedSem}`);
                        setOfferings(offs);
                        notify(`Published section ${secForm.courseCode}-${secForm.sectionNum} for ${secForm.semesterId}`);
                      } catch (err) {
                        notify(err.message, true);
                      }
                    }}
                  >
                    <div className="form-row">
                      <div className="field">
                        <label>Course</label>
                        <select value={secForm.courseCode} onChange={e => setSecForm({ ...secForm, courseCode: e.target.value })}>
                          {courses.map(c => <option key={c.code} value={c.code}>{c.code}</option>)}
                        </select>
                      </div>
                      <div className="field">
                        <label>Semester</label>
                        <select value={secForm.semesterId} onChange={e => setSecForm({ ...secForm, semesterId: e.target.value })}>
                          {semesters.filter(s => s.term_order > 3).map(s => <option key={s.semester_id} value={s.semester_id}>{s.semester_id}</option>)}
                        </select>
                      </div>
                      <div className="field"><label>Sec #</label><input value={secForm.sectionNum} onChange={e => setSecForm({ ...secForm, sectionNum: e.target.value })} /></div>
                    </div>
                    <div className="form-row">
                      <div className="field"><label>Schedule</label><input value={secForm.schedule} onChange={e => setSecForm({ ...secForm, schedule: e.target.value })} /></div>
                      <div className="field"><label>Instructor</label><input value={secForm.instructor} onChange={e => setSecForm({ ...secForm, instructor: e.target.value })} /></div>
                      <div className="field"><label>Seats</label><input type="number" value={secForm.capacity} onChange={e => setSecForm({ ...secForm, capacity: Number(e.target.value) })} /></div>
                      <button type="submit" className="btn btn-primary">Publish</button>
                    </div>
                  </form>
                </div>
              </div>

              <div className="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <h3 style={{ margin: 0 }}>Manage Section Seat Capacities ({selectedSem})</h3>
                  <select value={selectedSem} onChange={e => setSelectedSem(e.target.value)} style={{ padding: '6px 10px', borderRadius: 6 }}>
                    {semesters.filter(s => s.term_order > 3).map(s => <option key={s.semester_id} value={s.semester_id}>{s.semester_id}</option>)}
                  </select>
                </div>
                <table className="data-table">
                  <thead><tr><th>Section ID</th><th>Course</th><th>Schedule</th><th>Instructor</th><th>Enrolled</th><th>Seat Capacity</th></tr></thead>
                  <tbody>
                    {offerings.flatMap(c => c.sections.map(s => (
                      <tr key={s.section_id}>
                        <td><strong>{s.section_id}</strong></td>
                        <td>{c.code} — {c.name}</td>
                        <td>{s.schedule}</td>
                        <td>{s.instructor}</td>
                        <td>{s.enrolled}</td>
                        <td>
                          <input
                            type="number"
                            defaultValue={s.capacity}
                            style={{ width: 74, padding: '4px 6px', marginRight: 6 }}
                            onBlur={async e => {
                              const val = Number(e.target.value);
                              if (val === s.capacity) return;
                              try {
                                await api.put(`/api/requirements/sections/${s.section_id}/capacity`, { capacity: val });
                                const offs = await api.get(`/api/requirements/offerings/${selectedSem}`);
                                setOfferings(offs);
                                notify(`Updated ${s.section_id} capacity to ${val}`);
                              } catch (err) {
                                notify(err.message, true);
                              }
                            }}
                          />
                          <span style={{ fontSize: 12, color: '#64748b' }}>({s.availableSeats} free)</span>
                        </td>
                      </tr>
                    )))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* ==================== TAB 3: USERS & GRADE FIXES ==================== */}
          {tab === 'users' && (
            <>
              <div className="grid-2">
                <div className="card">
                  <h3>Create User Account</h3>
                  <form
                    onSubmit={async e => {
                      e.preventDefault();
                      try {
                        await api.post('/api/admin/users', userForm);
                        setUserForm({ name: '', email: '', role: 'STUDENT', track: 'Software Systems' });
                        await refreshAll();
                        notify('Created new user account successfully!');
                      } catch (err) {
                        notify(err.message, true);
                      }
                    }}
                  >
                    <div className="form-row">
                      <div className="field"><label>Full Name</label><input value={userForm.name} onChange={e => setUserForm({ ...userForm, name: e.target.value })} required /></div>
                      <div className="field"><label>Email</label><input type="email" value={userForm.email} onChange={e => setUserForm({ ...userForm, email: e.target.value })} required /></div>
                      <div className="field">
                        <label>Role</label>
                        <select value={userForm.role} onChange={e => setUserForm({ ...userForm, role: e.target.value })}>
                          <option value="STUDENT">STUDENT</option>
                          <option value="ADVISOR">ADVISOR</option>
                          <option value="ADMINISTRATOR">ADMINISTRATOR</option>
                        </select>
                      </div>
                      <button type="submit" className="btn btn-primary">Create Account</button>
                    </div>
                  </form>
                </div>

                <div className="card">
                  <h3>Student Record &amp; Grade Correction</h3>
                  <form
                    className="form-row"
                    onSubmit={async e => {
                      e.preventDefault();
                      try {
                        await api.post(`/api/student/${gradeFix.studentId}/records`, gradeFix);
                        notify(`Saved ${gradeFix.courseCode} = ${gradeFix.grade} for student ${gradeFix.studentId}!`);
                      } catch (err) {
                        notify(err.message, true);
                      }
                    }}
                  >
                    <div className="field">
                      <label>Student</label>
                      <select value={gradeFix.studentId} onChange={e => setGradeFix({ ...gradeFix, studentId: e.target.value })}>
                        {students.map(s => <option key={s.student_id} value={s.student_id}>{s.name} ({s.university_id})</option>)}
                      </select>
                    </div>
                    <div className="field">
                      <label>Course</label>
                      <select value={gradeFix.courseCode} onChange={e => setGradeFix({ ...gradeFix, courseCode: e.target.value })}>
                        {courses.map(c => <option key={c.code} value={c.code}>{c.code}</option>)}
                      </select>
                    </div>
                    <div className="field">
                      <label>Grade</label>
                      <select value={gradeFix.grade} onChange={e => setGradeFix({ ...gradeFix, grade: e.target.value })}>
                        {['A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'D', 'F'].map(g => <option key={g} value={g}>{g}</option>)}
                      </select>
                    </div>
                    <button type="submit" className="btn btn-primary">Apply Grade Fix</button>
                  </form>
                </div>
              </div>

              <div className="card">
                <h3>All User Accounts — Assign Roles &amp; Deactivate</h3>
                <table className="data-table">
                  <thead><tr><th>ID</th><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Actions</th></tr></thead>
                  <tbody>
                    {users.map(u => (
                      <tr key={u.id}>
                        <td><strong>{u.id}</strong></td>
                        <td>{u.name}</td>
                        <td>{u.email}</td>
                        <td>
                          <select
                            value={u.role}
                            disabled={u.id === user.id}
                            title={u.id === user.id ? 'Active Administrator cannot demote their own session account' : 'Assign user role'}
                            onChange={async e => {
                              try {
                                await api.put(`/api/admin/users/${u.id}/role`, { role: e.target.value });
                                await refreshAll();
                                notify(`Updated ${u.name} role to ${e.target.value}`);
                              } catch (err) {
                                notify(err.message, true);
                              }
                            }}
                            style={{ padding: '4px 8px', borderRadius: 6 }}
                          >
                            <option value="STUDENT">STUDENT</option>
                            <option value="ADVISOR">ADVISOR</option>
                            <option value="ADMINISTRATOR">ADMINISTRATOR</option>
                          </select>
                        </td>
                        <td>
                          <span className={`badge ${u.active ? 'badge-ok' : 'badge-err'}`}>
                            {u.active ? 'ACTIVE' : 'DEACTIVATED'}
                          </span>
                        </td>
                        <td>
                          <button
                            className={`btn btn-sm ${u.active ? 'btn-crimson' : 'btn-success'}`}
                            disabled={u.id === user.id}
                            onClick={async () => {
                              try {
                                await api.put(`/api/admin/users/${u.id}/active`, { active: !u.active });
                                await refreshAll();
                                notify(`${u.active ? 'Deactivated' : 'Activated'} account ${u.email}`);
                              } catch (err) {
                                notify(err.message, true);
                              }
                            }}
                          >
                            {u.active ? 'Deactivate' : 'Activate'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="card">
                <h3>Change Administrator Password</h3>
                <form
                  className="form-row"
                  onSubmit={async e => {
                    e.preventDefault();
                    try {
                      await api.put('/api/auth/password', pwForm);
                      setPwForm({ oldPassword: '', newPassword: '' });
                      notify('Administrator password updated successfully!');
                    } catch (err) {
                      notify(err.message, true);
                    }
                  }}
                >
                  <div className="field">
                    <label>Current Password</label>
                    <input
                      type="password"
                      value={pwForm.oldPassword}
                      onChange={e => setPwForm({ ...pwForm, oldPassword: e.target.value })}
                      required
                    />
                  </div>
                  <div className="field">
                    <label>New Password (minimum 6 characters)</label>
                    <input
                      type="password"
                      minLength={6}
                      value={pwForm.newPassword}
                      onChange={e => setPwForm({ ...pwForm, newPassword: e.target.value })}
                      required
                    />
                  </div>
                  <button type="submit" className="btn btn-primary">Update Password</button>
                </form>
              </div>
            </>
          )}

          {/* ==================== TAB 4: ACADEMIC RULES ==================== */}
          {tab === 'rules' && (
            <>
              <div className="card">
                <h3>Academic Planning Rules</h3>
                <p style={{ marginTop: 0, fontSize: 13, color: '#52627a' }}>
                  Configure credit-hour limits and academic probation caps. Rule updates are automatically checked against existing policies to prevent conflicts.
                </p>
                <table className="data-table">
                  <thead><tr><th>Code</th><th>Rule Name</th><th>Description</th><th>Value</th><th>Save</th></tr></thead>
                  <tbody>
                    {rulesData.rules.map(r => (
                      <tr key={r.code}>
                        <td><strong>{r.code}</strong></td>
                        <td>{r.name}</td>
                        <td>{r.description}</td>
                        <td>
                          <input
                            type="number"
                            step="0.5"
                            defaultValue={r.numeric_value}
                            id={`rule-val-${r.code}`}
                            style={{ width: 85, padding: '5px 8px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                          />
                        </td>
                        <td>
                          <button
                            className="btn btn-primary btn-sm"
                            onClick={async () => {
                              const val = Number(document.getElementById(`rule-val-${r.code}`).value);
                              try {
                                await api.put('/api/admin/rules', {
                                  code: r.code,
                                  name: r.name,
                                  ruleType: r.rule_type,
                                  numericValue: val,
                                  secondaryValue: r.secondary_value,
                                  description: r.description
                                });
                                await refreshAll();
                                notify(`Saved ${r.code} = ${val} and logged administrative change!`);
                              } catch (err) {
                                notify(err.message, true);
                              }
                            }}
                          >
                            Validate &amp; Save
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="card">
                <h3>Administrator Audit Log</h3>
                <table className="data-table">
                  <thead><tr><th>ID</th><th>Admin</th><th>Action</th><th>Target</th><th>Timestamp</th></tr></thead>
                  <tbody>
                    {rulesData.audits.map(a => (
                      <tr key={a.id}><td>{a.id}</td><td>{a.admin_id}</td><td><strong>{a.action}</strong></td><td>{a.target_id}</td><td>{a.timestamp}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* ==================== TAB 5: SEMESTERS ==================== */}
          {tab === 'semesters' && (
            <>
              <div className="card">
                <h3>Configure Academic Semester &amp; Registration Window</h3>
                <form
                  onSubmit={async e => {
                    e.preventDefault();
                    try {
                      await api.post('/api/admin/semesters', semForm);
                      await refreshAll();
                      notify(`Configured semester ${semForm.semesterId} with validated registration dates!`);
                    } catch (err) {
                      notify(err.message, true);
                    }
                  }}
                >
                  <div className="form-row">
                    <div className="field"><label>Semester ID</label><input value={semForm.semesterId} onChange={e => setSemForm({ ...semForm, semesterId: e.target.value })} required /></div>
                    <div className="field"><label>Display Name</label><input value={semForm.name} onChange={e => setSemForm({ ...semForm, name: e.target.value })} required /></div>
                    <div className="field"><label>Semester Start</label><input type="date" value={semForm.startDate} onChange={e => setSemForm({ ...semForm, startDate: e.target.value })} required /></div>
                    <div className="field"><label>Semester End</label><input type="date" value={semForm.endDate} onChange={e => setSemForm({ ...semForm, endDate: e.target.value })} required /></div>
                  </div>
                  <div className="form-row">
                    <div className="field"><label>Registration Opens</label><input type="date" value={semForm.regOpens} onChange={e => setSemForm({ ...semForm, regOpens: e.target.value })} required /></div>
                    <div className="field"><label>Registration Closes</label><input type="date" value={semForm.regCloses} onChange={e => setSemForm({ ...semForm, regCloses: e.target.value })} required /></div>
                    <button type="submit" className="btn btn-primary">Save Semester</button>
                  </div>
                </form>
              </div>

              <div className="card">
                <h3>Configured Academic Calendar ({semesters.length} semesters)</h3>
                <table className="data-table">
                  <thead><tr><th>Semester ID</th><th>Name</th><th>Term Dates</th><th>Registration Window</th><th>Status</th></tr></thead>
                  <tbody>
                    {semesters.map(s => (
                      <tr key={s.semester_id}>
                        <td><strong>{s.semester_id}</strong></td>
                        <td>{s.name}</td>
                        <td>{s.start_date} → {s.end_date}</td>
                        <td>{s.reg_opens} → {s.reg_closes}</td>
                        <td>{s.is_current ? <span className="badge badge-ok">CURRENT</span> : <span className="badge badge-info">SCHEDULED</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* ==================== TAB 6: REPORTS & EXPORT ==================== */}
          {tab === 'reports' && (
            <>
              <div className="card no-print">
                <h3>Generate Graduation &amp; Course-Demand Reports</h3>
                <div className="form-row">
                  <div className="field">
                    <label>Academic Track Filter</label>
                    <select value={rptFilter.track} onChange={e => setRptFilter({ ...rptFilter, track: e.target.value })}>
                      <option value="ALL">All Tracks</option>
                      <option value="Software Systems">Software Systems</option>
                      <option value="AI & Data Science">AI &amp; Data Science</option>
                    </select>
                  </div>
                  <div className="field">
                    <label>Target Semester Demand Filter</label>
                    <select value={rptFilter.semesterId} onChange={e => setRptFilter({ ...rptFilter, semesterId: e.target.value })}>
                      <option value="ALL">All Planned Semesters</option>
                      {semesters.filter(s => s.term_order > 3).map(s => <option key={s.semester_id} value={s.semester_id}>{s.semester_id}</option>)}
                    </select>
                  </div>
                  <button
                    className="btn btn-primary"
                    onClick={async () => {
                      try {
                        const r = await api.post('/api/reports/generate', {
                          reportType: 'GRADUATION_AND_DEMAND',
                          filter: rptFilter
                        });
                        setReport(r);
                        notify(`Compiled report ${r.reportId} successfully!`);
                      } catch (err) {
                        notify(err.message, true);
                      }
                    }}
                  >
                    Generate Report
                  </button>
                  {report && (
                    <>
                      <a
                        className="btn btn-success"
                        href={`/api/reports/${report.reportId}/export.csv?token=${getToken()}`}
                        download
                      >
                        Export Excel / CSV
                      </a>
                      <button className="btn btn-outline" onClick={() => window.print()}>
                        Export / Print PDF
                      </button>
                    </>
                  )}
                </div>
              </div>

              {report && (
                <div className="card">
                  <h3>Report {report.reportId} — Filters: Track={report.filtersUsed.track}, Semester={report.filtersUsed.semesterId}</h3>
                  <div className="grid-3">
                    <div className="stat-card"><div className="stat-label">Total Cohort Students</div><div className="stat-value">{report.totalStudents}</div></div>
                    <div className="stat-card green"><div className="stat-label">On-Track Students</div><div className="stat-value">{report.onTrackCount}</div></div>
                    <div className="stat-card crimson"><div className="stat-label">Delayed Students</div><div className="stat-value">{report.delayedCount}</div></div>
                  </div>

                  <h4>Graduation Cohort Summary</h4>
                  <table className="data-table" style={{ marginBottom: 18 }}>
                    <thead><tr><th>Student</th><th>Track</th><th>Expected</th><th>Predicted</th><th>Status</th><th>Delay Reasons</th></tr></thead>
                    <tbody>
                      {report.studentRows.map(r => (
                        <tr key={r.studentId}>
                          <td><strong>{r.studentName}</strong> ({r.studentId})</td>
                          <td>{r.track}</td>
                          <td>{r.expectedSemester}</td>
                          <td>{r.predictedSemester}</td>
                          <td><span className={`badge ${r.status === 'On Track' ? 'badge-ok' : 'badge-err'}`}>{r.status}</span></td>
                          <td>{r.reasons}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  <h4>Course Demand &amp; Delay-Causing Bottlenecks</h4>
                  <table className="data-table">
                    <thead><tr><th>Course Code</th><th>Name</th><th>Planned Study-Plan Demand</th><th>Failed Count (Delay Bottleneck)</th></tr></thead>
                    <tbody>
                      {report.courseDemand.map(c => (
                        <tr key={c.code}>
                          <td><strong>{c.code}</strong></td>
                          <td>{c.name}</td>
                          <td>{c.plannedStudents} student plan(s)</td>
                          <td>{c.failedCount > 0 ? <span className="badge badge-err">{c.failedCount} failed</span> : '0'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          {/* ==================== TAB 7: LIVE SQLITE DATABASE INSPECTOR ==================== */}
          {tab === 'live_db' && dbSnap && (
            <div className="card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
                <div>
                  <h3 style={{ margin: 0 }}>Live Database Inspector</h3>
                  <div style={{ fontSize: 12, color: '#52627a' }}>
                    SQLite Database File: <code>{dbSnap.dbPath}</code>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <select value={dbTable} onChange={e => setDbTable(e.target.value)} style={{ padding: '7px 10px', borderRadius: 7 }}>
                    {dbSnap.tables.map(t => (
                      <option key={t.table} value={t.table}>
                        {t.label} ({dbSnap.counts[t.table]} rows)
                      </option>
                    ))}
                  </select>
                  <button className="btn btn-primary btn-sm" onClick={() => loadDbInspector(dbTable)}>
                    Refresh Live Rows
                  </button>
                </div>
              </div>

              {dbSnap.rows.length === 0 ? (
                <p>Table <code>{dbSnap.activeTable}</code> currently has 0 rows.</p>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table className="data-table">
                    <thead>
                      <tr>{Object.keys(dbSnap.rows[0]).map(col => <th key={col}>{col}</th>)}</tr>
                    </thead>
                    <tbody>
                      {dbSnap.rows.map((row, i) => (
                        <tr key={i}>
                          {Object.values(row).map((val, j) => (
                            <td key={j} style={{ maxWidth: 260, wordBreak: 'break-word', fontFamily: 'Consolas, monospace', fontSize: 11.8 }}>
                              {String(val ?? '')}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
