const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { EventEmitter } = require('node:events');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'degreepath-admin-test-'));
const testDbPath = path.join(tmpDir, 'test_admin.sqlite');
process.env.DB_PATH = testDbPath;

const { getDb } = require('../src/db/database');
const { app } = require('../src/server');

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
    if (body !== undefined) req._body = true;

    const res = new EventEmitter();
    res.statusCode = 200;
    res.headers = {};
    res.locals = {};
    res.setHeader = (k, v) => { res.headers[k.toLowerCase()] = v; };
    res.getHeader = k => res.headers[k.toLowerCase()];
    res.removeHeader = k => { delete res.headers[k.toLowerCase()]; };
    res.status = code => { res.statusCode = code; return res; };
    res.json = payload => { resolve({ status: res.statusCode, body: payload }); return res; };
    res.send = payload => {
      let parsed = payload;
      if (typeof payload === 'string') {
        try { parsed = JSON.parse(payload); } catch (_e) { /* raw */ }
      }
      resolve({ status: res.statusCode, body: parsed });
      return res;
    };
    res.end = (chunk = '') => res.send(chunk);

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

describe('DegreePath Administrator Access & Recovery Verification', () => {
  let db = null;

  before(() => {
    db = getDb();
  });

  after(() => {
    try {
      if (db && typeof db.close === 'function') db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch (_e) { /* ignore WAL cleanup timing */ }
  });

  it('1. Administrator login authenticates Rokaya Elbanna (admin@aiu.edu.eg) with role ADMINISTRATOR and loads all Admin Portal endpoints', async () => {
    const loginRes = await dispatchExpress('POST', '/api/auth/login', {
      body: { email: 'admin@aiu.edu.eg', password: 'Password123!' }
    });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.body.user.email, 'admin@aiu.edu.eg');
    assert.equal(loginRes.body.user.name, 'Rokaya Elbanna');
    assert.equal(loginRes.body.user.role, 'ADMINISTRATOR');
    assert.ok(loginRes.body.token);

    const token = loginRes.body.token;
    const meRes = await dispatchExpress('GET', '/api/auth/me', { token });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.user.role, 'ADMINISTRATOR');

    // Verify all Admin Portal refreshAll() endpoints succeed
    for (const endpoint of [
      '/api/catalog/courses',
      '/api/requirements/program/CSE-BSC',
      '/api/admin/semesters',
      '/api/admin/users',
      '/api/admin/students',
      '/api/admin/rules',
      '/api/db/inspect?table=d1_users'
    ]) {
      const r = await dispatchExpress('GET', endpoint, { token });
      assert.equal(r.status, 200, `Expected 200 on ${endpoint}`);
    }
  });

  it('2. Prevents active Administrator from accidentally demoting or deactivating their own account', async () => {
    const loginRes = await dispatchExpress('POST', '/api/auth/login', {
      body: { email: 'admin@aiu.edu.eg', password: 'Password123!' }
    });
    const token = loginRes.body.token;

    const demoteRes = await dispatchExpress('PUT', '/api/admin/users/USR-ADM-01/role', {
      token,
      body: { role: 'STUDENT' }
    });
    assert.equal(demoteRes.status, 400);
    assert.match(demoteRes.body.error, /cannot remove the ADMINISTRATOR role from their own active account/i);

    const deactRes = await dispatchExpress('PUT', '/api/admin/users/USR-ADM-01/active', {
      token,
      body: { active: false }
    });
    assert.equal(deactRes.status, 400);
    assert.match(deactRes.body.error, /cannot deactivate their own active session account/i);
  });

  it('3. Supports authenticated password change and CLI recovery without affecting other users', async () => {
    const otherUsersBefore = JSON.stringify(
      db.prepare("SELECT id, email, role, active FROM d1_users WHERE id != 'USR-ADM-01' ORDER BY id").all()
    );

    // Simulate accidental demotion in DB, then run manage_admin.js --restore
    db.prepare("UPDATE d1_users SET role = 'STUDENT', active = 0 WHERE id = 'USR-ADM-01'").run();
    const scriptPath = path.join(__dirname, '..', 'scripts', 'manage_admin.js');
    execFileSync(process.execPath, [scriptPath, '--restore'], {
      env: { ...process.env, DB_PATH: testDbPath }
    });

    const restored = db.prepare("SELECT name, email, role, active FROM d1_users WHERE id = 'USR-ADM-01'").get();
    assert.equal(restored.name, 'Rokaya Elbanna');
    assert.equal(restored.email, 'admin@aiu.edu.eg');
    assert.equal(restored.role, 'ADMINISTRATOR');
    assert.equal(restored.active, 1);

    // Test authenticated PUT /api/auth/password
    const login1 = await dispatchExpress('POST', '/api/auth/login', {
      body: { email: 'admin@aiu.edu.eg', password: 'Password123!' }
    });
    assert.equal(login1.status, 200);

    const pwChange = await dispatchExpress('PUT', '/api/auth/password', {
      token: login1.body.token,
      body: { oldPassword: 'Password123!', newPassword: 'NewAdminPass456!' }
    });
    assert.equal(pwChange.status, 200);

    const oldFail = await dispatchExpress('POST', '/api/auth/login', {
      body: { email: 'admin@aiu.edu.eg', password: 'Password123!' }
    });
    assert.equal(oldFail.status, 400);

    const newOk = await dispatchExpress('POST', '/api/auth/login', {
      body: { email: 'admin@aiu.edu.eg', password: 'NewAdminPass456!' }
    });
    assert.equal(newOk.status, 200);
    assert.equal(newOk.body.user.role, 'ADMINISTRATOR');

    // Test CLI --set-password back to Password123!
    execFileSync(process.execPath, [scriptPath, '--set-password', 'Password123!'], {
      env: { ...process.env, DB_PATH: testDbPath }
    });
    const resetOk = await dispatchExpress('POST', '/api/auth/login', {
      body: { email: 'admin@aiu.edu.eg', password: 'Password123!' }
    });
    assert.equal(resetOk.status, 200);

    const otherUsersAfter = JSON.stringify(
      db.prepare("SELECT id, email, role, active FROM d1_users WHERE id != 'USR-ADM-01' ORDER BY id").all()
    );
    assert.equal(otherUsersAfter, otherUsersBefore, 'Other user accounts and roles must remain untouched');
  });
});
