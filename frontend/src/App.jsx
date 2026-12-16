import React, { useEffect, useState } from 'react';
import { api, getToken, setToken } from './api';
import LoginPage from './pages/LoginPage';
import StudentPortal from './pages/StudentPortal';
import AdvisorPortal from './pages/AdvisorPortal';
import AdminPortal from './pages/AdminPortal';

export default function App() {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setChecking(false);
      return;
    }
    api.get('/api/auth/me')
      .then(res => setUser(res.user))
      .catch(() => setToken(''))
      .finally(() => setChecking(false));
  }, []);

  async function handleLogout() {
    try { await api.post('/api/auth/logout'); } catch (_e) {}
    setToken('');
    setUser(null);
  }

  if (checking) {
    return <div style={{ padding: 40, textAlign: 'center', fontFamily: 'Segoe UI' }}>Loading DegreePath...</div>;
  }

  if (!user) {
    return <LoginPage onLogin={u => setUser(u)} />;
  }

  if (user.role === 'STUDENT') {
    return <StudentPortal user={user} onLogout={handleLogout} />;
  }
  if (user.role === 'ADVISOR') {
    return <AdvisorPortal user={user} onLogout={handleLogout} />;
  }
  return <AdminPortal user={user} onLogout={handleLogout} />;
}
