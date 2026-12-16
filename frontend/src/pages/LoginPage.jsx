import React, { useState } from 'react';
import { api, setToken } from '../api';

const DEMO_ACCOUNTS = [
  {
    label: 'Amir Emil — Student (On Track)',
    sub: 'Student Portal · 50% complete · Software Systems',
    email: 'amir.student@aiu.edu.eg',
    password: 'Password123!'
  },
  {
    label: 'Sara Khaled — Student (Delayed / At-Risk)',
    sub: 'Student Portal · Retake needed · Submitted Study Plan',
    email: 'sara.delayed@aiu.edu.eg',
    password: 'Password123!'
  },
  {
    label: 'Dr. Tarek Mansour — Academic Advisor',
    sub: 'Advisor Portal · Assigned Students, Plan Review & Alerts',
    email: 'advisor@aiu.edu.eg',
    password: 'Password123!'
  },
  {
    label: 'Rokaya Elbanna — Administrator',
    sub: 'Admin Portal · Catalog, Rules, Semesters, Reports & Database',
    email: 'admin@aiu.edu.eg',
    password: 'Password123!'
  }
];

export default function LoginPage({ onLogin }) {
  const [email, setEmail] = useState('amir.student@aiu.edu.eg');
  const [password, setPassword] = useState('Password123!');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e, customEmail, customPw) {
    if (e) e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api.post('/api/auth/login', {
        email: customEmail ?? email,
        password: customPw ?? password
      });
      setToken(res.token);
      onLogin(res.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-left">
          <div>
            <span className="brand-badge">ALAMEIN INTERNATIONAL UNIVERSITY</span>
            <h1 style={{ margin: '6px 0 6px', fontSize: 28 }}>DegreePath</h1>
            <p style={{ margin: '0 0 22px', color: '#cbd5e1', fontSize: 13.5 }}>
              Academic Planning &amp; Graduation Prediction System for Students, Academic Advisors, and University Administrators.
            </p>

            <div style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 8, color: '#93c5fd' }}>
              Quick Demo Role Sign-In
            </div>
            {DEMO_ACCOUNTS.map(acc => (
              <button
                key={acc.email}
                type="button"
                className="demo-acc-btn"
                onClick={() => {
                  setEmail(acc.email);
                  setPassword(acc.password);
                  handleSubmit(null, acc.email, acc.password);
                }}
              >
                <div style={{ fontWeight: 700, fontSize: 13 }}>{acc.label}</div>
                <div style={{ fontSize: 11.5, color: '#cbd5e1' }}>{acc.sub}</div>
              </button>
            ))}
          </div>

          <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid rgba(255,255,255,0.18)', fontSize: 12.5 }}>
            Explore the UI design?{' '}
            <a href="/prototype/index.html" target="_blank" rel="noreferrer" style={{ color: '#fde047', fontWeight: 700 }}>
              Open Interactive UI Prototype →
            </a>
          </div>
        </div>

        <div className="login-right">
          <h2 style={{ margin: '0 0 4px', color: '#0f2350' }}>Sign in to DegreePath</h2>
          <p style={{ margin: '0 0 20px', fontSize: 13, color: '#52627a' }}>
            Enter your university credentials to access your Student, Advisor, or Administrator dashboard.
          </p>

          {error && <div className="toast toast-err">{error}</div>}

          <form onSubmit={handleSubmit}>
            <div className="field" style={{ marginBottom: 14 }}>
              <label>University Email Address</label>
              <input
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="name@aiu.edu.eg"
                required
              />
            </div>

            <div className="field" style={{ marginBottom: 20 }}>
              <label>Password</label>
              <input
                type="password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="Enter password"
                required
              />
            </div>

            <button type="submit" className="btn btn-primary" style={{ width: '100%', justifyContent: 'center', padding: '11px' }} disabled={loading}>
              {loading ? 'Signing in...' : 'Log In to Portal'}
            </button>
          </form>

          <div style={{ marginTop: 22, fontSize: 12, color: '#64748b', background: '#f8fafc', padding: 12, borderRadius: 8, border: '1px solid #e2e8f0' }}>
            <strong>Account Security:</strong> Passwords are protected using salted cryptographic hashes. Deactivated accounts cannot sign in, and 5 consecutive failed attempts temporarily lock access for 15 minutes.
          </div>
        </div>
      </div>
    </div>
  );
}
