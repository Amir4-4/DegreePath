import React, { useEffect, useState } from 'react';
import { api } from '../api';

const TABS = [
  { id: 'students', label: '1. Assigned Students & Monitor (FR-17/19)' },
  { id: 'reviews',  label: '2. Review Study Plans (FR-18)' },
  { id: 'alerts',   label: '3. Academic Alerts & Retry (FR-20)' },
  { id: 'account',  label: '4. Account Settings (FR-01.3)' }
];

export default function AdvisorPortal({ user, onLogout }) {
  const [tab, setTab] = useState('students');
  const [msg, setMsg] = useState(null);

  const [students, setStudents] = useState([]);
  const [plans, setPlans] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [simFail, setSimFail] = useState(false);

  const [rejectReasons, setRejectReasons] = useState({});
  const [feedbackTexts, setFeedbackTexts] = useState({});
  const [alertForm, setAlertForm] = useState({
    studentId: 'STU-02',
    category: 'DELAY_RISK',
    reason: 'Please register CSE201 retake in Spring-2027 to unblock CSE301 Algorithms.'
  });
  const [pwForm, setPwForm] = useState({ oldPassword: '', newPassword: '' });

  const notify = (text, isErr = false) => setMsg({ text, isErr });

  async function refreshAll() {
    try {
      const [stus, plns, alts] = await Promise.all([
        api.get('/api/advising/students'),
        api.get('/api/advising/plans'),
        api.get('/api/notifications/alerts')
      ]);
      setStudents(stus);
      setPlans(plns);
      setAlerts(alts);
      if (stus.length > 0 && !stus.some(s => s.student_id === alertForm.studentId)) {
        setAlertForm(f => ({ ...f, studentId: stus[0].student_id }));
      }
    } catch (e) {
      notify(e.message, true);
    }
  }

  useEffect(() => { refreshAll(); }, []);

  const submittedCount = plans.filter(p => p.status === 'SUBMITTED').length;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-box">
          <span className="brand-badge">IAdvisorPortal</span>
          <h2 className="brand-title">DegreePath</h2>
          <div className="brand-sub">Academic Advising Console</div>
        </div>

        <nav className="nav-list">
          {TABS.map(t => (
            <button
              key={t.id}
              className={`nav-btn ${tab === t.id ? 'active' : ''}`}
              onClick={() => { setTab(t.id); setMsg(null); }}
            >
              <span>{t.label}</span>
              {t.id === 'reviews' && submittedCount > 0 && <span className="nav-pill">{submittedCount}</span>}
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="user-chip-name">{user.name}</div>
          <div className="user-chip-role">Academic Advisor · {user.email}</div>
          <button className="btn btn-outline btn-sm" style={{ width: '100%', justifyContent: 'center' }} onClick={onLogout}>
            Log Out
          </button>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div>
            <h1>{TABS.find(t => t.id === tab)?.label}</h1>
            <div className="topbar-sub">SS-09 Advising Service &amp; SS-10 Notification Service</div>
          </div>
          <a href="/prototype/index.html" target="_blank" rel="noreferrer" className="btn btn-outline btn-sm">
            UI Prototype
          </a>
        </header>

        <main className="content-wrap">
          {msg && (
            <div className={`toast ${msg.isErr ? 'toast-err' : 'toast-ok'}`}>
              <span>{msg.text}</span>
              <button className="btn btn-sm btn-outline" onClick={() => setMsg(null)}>Dismiss</button>
            </div>
          )}

          {/* ==================== TAB 1: ASSIGNED STUDENTS & MONITORING (FR-17 & FR-19) ==================== */}
          {tab === 'students' && (
            <>
              <div className="grid-3">
                <div className="stat-card"><div className="stat-label">Assigned Students (FR-17.2)</div><div className="stat-value">{students.length}</div></div>
                <div className="stat-card crimson"><div className="stat-label">At-Risk / Delayed (FR-19.3)</div><div className="stat-value">{students.filter(s => s.prediction?.delayed).length}</div></div>
                <div className="stat-card green"><div className="stat-label">Pending Plan Reviews</div><div className="stat-value">{submittedCount}</div></div>
              </div>

              {students.map(s => (
                <div key={s.student_id} className="card" style={{ borderLeft: s.prediction?.delayed ? '5px solid #c8102e' : '5px solid #16a34a' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                    <div>
                      <h3 style={{ margin: 0 }}>{s.name} ({s.university_id})</h3>
                      <div style={{ fontSize: 13, color: '#52627a' }}>
                        {s.email} · Track: <strong>{s.track}</strong> · Expected: {s.expected_grad_semester} → Predicted: <strong>{s.prediction?.predictedSemester}</strong>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <span className={`badge ${s.prediction?.delayed ? 'badge-err' : 'badge-ok'}`}>
                        {s.prediction?.delayed ? `AT-RISK: ${s.prediction.statusLabel}` : 'ON TRACK'}
                      </span>
                      <button
                        className="btn btn-crimson btn-sm"
                        onClick={() => {
                          setAlertForm(f => ({ ...f, studentId: s.student_id }));
                          setTab('alerts');
                        }}
                      >
                        Issue Alert
                      </button>
                    </div>
                  </div>

                  <div className="grid-4" style={{ marginTop: 12, marginBottom: 8 }}>
                    <div className="stat-card"><div className="stat-label">Earned Credits (FR-19.2)</div><div className="stat-value" style={{ fontSize: 19 }}>{s.progress.earnedCredits} / {s.progress.requiredCredits}</div></div>
                    <div className="stat-card"><div className="stat-label">Completion %</div><div className="stat-value" style={{ fontSize: 19 }}>{s.progress.percentage}%</div></div>
                    <div className="stat-card"><div className="stat-label">GPA</div><div className="stat-value" style={{ fontSize: 19 }}>{s.progress.gpa}</div></div>
                    <div className="stat-card"><div className="stat-label">Failed Courses (FR-19.1)</div><div className="stat-value" style={{ fontSize: 19 }}>{s.progress.failedCourses.map(f => f.course_code).join(', ') || 'None'}</div></div>
                  </div>

                  {s.prediction?.reasons?.length > 0 && (
                    <div style={{ background: '#fff5f5', border: '1px solid #fecaca', borderRadius: 8, padding: 10, fontSize: 13, color: '#991b1b' }}>
                      <strong>Flagged Delay Reasons (FR-19.3):</strong>
                      {s.prediction.reasons.map((r, idx) => <div key={idx}>• [{r.category}] {r.explanation}</div>)}
                    </div>
                  )}
                </div>
              ))}
            </>
          )}

          {/* ==================== TAB 2: REVIEW STUDY PLANS (FR-18) ==================== */}
          {tab === 'reviews' && (
            <div className="card">
              <h3>Submitted &amp; Reviewed Student Study Plans (Read-Only View — FR-18.1 to FR-18.3)</h3>
              {plans.length === 0 && <p>No study plans from assigned students.</p>}
              {plans.map(plan => (
                <div key={plan.planId} style={{ border: '1px solid #cbd5e1', borderRadius: 10, padding: 16, marginBottom: 18 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                    <div>
                      <strong style={{ fontSize: 15 }}>{plan.studentName} ({plan.universityId}) — {plan.name}</strong>{' '}
                      <span className={`badge ${plan.status === 'APPROVED' ? 'badge-ok' : plan.status === 'REJECTED' ? 'badge-err' : plan.status === 'SUBMITTED' ? 'badge-info' : 'badge-warn'}`}>
                        {plan.status}
                      </span>
                      <div style={{ fontSize: 12.5, color: '#52627a', marginTop: 2 }}>
                        Track: {plan.track} · Total Planned Credits: {plan.totalCredits} hrs
                      </div>
                    </div>

                    {plan.status === 'SUBMITTED' && (
                      <button
                        className="btn btn-success btn-sm"
                        onClick={async () => {
                          try {
                            const res = await api.post(`/api/advising/plans/${plan.planId}/approve`);
                            await refreshAll();
                            notify(`Plan APPROVED! Student notified via Notification Service (${res.notification.deliveryStatus}).`);
                          } catch (err) {
                            notify(err.message, true);
                          }
                        }}
                      >
                        ✓ Approve Plan (FR-18.2)
                      </button>
                    )}
                  </div>

                  <div className="sem-grid">
                    {plan.semesters.map(s => (
                      <div key={s.semesterId} className="sem-box">
                        <div className="sem-box-hdr"><span>{s.semesterId}</span><span>{s.credits} hrs</span></div>
                        {(s.courseDetails || []).map(c => (
                          <div key={c.code} className="course-tag">
                            <span><strong>{c.code}</strong> {c.name}</span>
                            <span>{c.credits} cr</span>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>

                  {plan.status === 'SUBMITTED' && (
                    <div className="form-row" style={{ marginTop: 12 }}>
                      <div className="field">
                        <label>Rejection Reason (Required if rejecting — FR-18.2)</label>
                        <input
                          value={rejectReasons[plan.planId] || ''}
                          onChange={e => setRejectReasons({ ...rejectReasons, [plan.planId]: e.target.value })}
                          placeholder="e.g., Balance Fall-2027 load to at least 9 credit hours"
                        />
                      </div>
                      <button
                        className="btn btn-crimson btn-sm"
                        onClick={async () => {
                          try {
                            const res = await api.post(`/api/advising/plans/${plan.planId}/reject`, {
                              reason: rejectReasons[plan.planId] || ''
                            });
                            await refreshAll();
                            notify(`Plan REJECTED with reason. Student notified (${res.notification.deliveryStatus}).`);
                          } catch (err) {
                            notify(err.message, true);
                          }
                        }}
                      >
                        ✕ Reject Plan
                      </button>
                    </div>
                  )}

                  <div className="form-row" style={{ marginTop: 10 }}>
                    <div className="field">
                      <label>Advisor Guidance Feedback (FR-18.3)</label>
                      <input
                        value={feedbackTexts[plan.planId] || ''}
                        onChange={e => setFeedbackTexts({ ...feedbackTexts, [plan.planId]: e.target.value })}
                        placeholder="Write advising guidance visible to the student..."
                      />
                    </div>
                    <button
                      className="btn btn-outline btn-sm"
                      onClick={async () => {
                        try {
                          await api.post(`/api/advising/plans/${plan.planId}/feedback`, {
                            comment: feedbackTexts[plan.planId] || ''
                          });
                          setFeedbackTexts({ ...feedbackTexts, [plan.planId]: '' });
                          await refreshAll();
                          notify('Feedback saved in D8 Advising DB and dispatched to student inbox!');
                        } catch (err) {
                          notify(err.message, true);
                        }
                      }}
                    >
                      Submit Feedback
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* ==================== TAB 3: ALERTS & EMAIL RETRY (FR-20) ==================== */}
          {tab === 'alerts' && (
            <>
              <div className="card">
                <h3>Issue Academic Alert to Assigned Student (FR-20.1 &amp; FR-20.2)</h3>
                <form
                  className="form-row"
                  onSubmit={async e => {
                    e.preventDefault();
                    try {
                      const res = await api.post('/api/notifications/alerts', alertForm);
                      await refreshAll();
                      notify(
                        res.delivered
                          ? `Alert ${res.alertId} saved in D9 Notification DB and emailed immediately (DELIVERED)!`
                          : `Alert ${res.alertId} saved; email gateway failed so status is recorded as FAILED_RETRY for retry!`
                      );
                    } catch (err) {
                      notify(err.message, true);
                    }
                  }}
                >
                  <div className="field">
                    <label>Assigned Student</label>
                    <select value={alertForm.studentId} onChange={e => setAlertForm({ ...alertForm, studentId: e.target.value })}>
                      {students.map(s => <option key={s.student_id} value={s.student_id}>{s.name} ({s.university_id})</option>)}
                    </select>
                  </div>
                  <div className="field">
                    <label>Alert Category</label>
                    <select value={alertForm.category} onChange={e => setAlertForm({ ...alertForm, category: e.target.value })}>
                      <option value="DELAY_RISK">DELAY_RISK</option>
                      <option value="FAILED_PREREQUISITE">FAILED_PREREQUISITE</option>
                      <option value="LOW_CREDIT_LOAD">LOW_CREDIT_LOAD</option>
                      <option value="ADVISING_MEETING">ADVISING_MEETING</option>
                    </select>
                  </div>
                  <div className="field" style={{ flex: 2 }}>
                    <label>Reason / Action Needed</label>
                    <input value={alertForm.reason} onChange={e => setAlertForm({ ...alertForm, reason: e.target.value })} required />
                  </div>
                  <button type="submit" className="btn btn-crimson">Create &amp; Send Alert</button>
                </form>

                <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid #e2e8f0', display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', fontSize: 13 }}>
                  <strong>External Notification System Controls (FR-20.2 Retry Demo):</strong>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <input
                      type="checkbox"
                      checked={simFail}
                      onChange={async e => {
                        const val = e.target.checked;
                        setSimFail(val);
                        await api.post('/api/notifications/gateway-toggle', { simulateFailure: val });
                        notify(val ? 'Simulated email gateway outage ON (new notifications record FAILED_RETRY)' : 'Email gateway restored ONLINE');
                      }}
                    />
                    Simulate External Email Gateway Outage
                  </label>
                  <button
                    className="btn btn-outline btn-sm"
                    onClick={async () => {
                      const r = await api.post('/api/notifications/retry');
                      notify(`Retried ${r.attempted} failed notification(s); delivered ${r.delivered}.`);
                    }}
                  >
                    Retry Failed Notifications (retryFailed)
                  </button>
                </div>
              </div>

              <div className="card">
                <h3>Issued Academic Alerts — Track &amp; Update Status (FR-20.3)</h3>
                <table className="data-table">
                  <thead><tr><th>Alert ID</th><th>Student</th><th>Category</th><th>Reason</th><th>Status</th><th>Update Status</th></tr></thead>
                  <tbody>
                    {alerts.map(a => (
                      <tr key={a.alert_id}>
                        <td><strong>{a.alert_id}</strong></td>
                        <td>{a.student_name} ({a.university_id})</td>
                        <td><span className="badge badge-warn">{a.category}</span></td>
                        <td>{a.reason}</td>
                        <td>
                          <span className={`badge ${a.status === 'RESOLVED' ? 'badge-ok' : a.status === 'ACKNOWLEDGED' ? 'badge-info' : 'badge-err'}`}>
                            {a.status}
                          </span>
                        </td>
                        <td>
                          <select
                            value={a.status}
                            onChange={async e => {
                              await api.put(`/api/notifications/alerts/${a.alert_id}`, { status: e.target.value });
                              await refreshAll();
                              notify(`Alert ${a.alert_id} updated to ${e.target.value}`);
                            }}
                            style={{ padding: '4px 8px', borderRadius: 6 }}
                          >
                            <option value="OPEN">OPEN</option>
                            <option value="ACKNOWLEDGED">ACKNOWLEDGED</option>
                            <option value="RESOLVED">RESOLVED</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* ==================== TAB 4: ACCOUNT SETTINGS ==================== */}
          {tab === 'account' && (
            <div className="card" style={{ maxWidth: 480 }}>
              <h3>Change Advisor Password (FR-01.3)</h3>
              <form
                onSubmit={async e => {
                  e.preventDefault();
                  try {
                    await api.put('/api/auth/password', pwForm);
                    setPwForm({ oldPassword: '', newPassword: '' });
                    notify('Password changed!');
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
                  <label>New Password</label>
                  <input type="password" value={pwForm.newPassword} onChange={e => setPwForm({ ...pwForm, newPassword: e.target.value })} required />
                </div>
                <button type="submit" className="btn btn-primary">Save Password</button>
              </form>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
