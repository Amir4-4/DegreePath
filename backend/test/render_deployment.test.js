const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');

// Simulate a brand-new empty container filesystem on Render Free (no existing SQLite file)
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'degreepath-render-fresh-'));
const freshDbPath = path.join(tmpDir, 'data', 'degreepath.sqlite');
process.env.DB_PATH = freshDbPath;
process.env.PORT = '10000'; // Render's default injected PORT

const ROOT_DIR = path.join(__dirname, '..', '..');
const { getDb } = require('../src/db/database');
const { app } = require('../src/server');

function dispatchExpress(method, url, { token, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = new EventEmitter();
    req.method = method.toUpperCase();
    req.url = url;
    req.originalUrl = url;
    req.path = url.split('?')[0];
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
    res.sendFile = (filePath, cb) => {
      try {
        const content = fs.readFileSync(filePath, 'utf8');
        resolve({ status: res.statusCode, body: content, filePath });
      } catch (err) {
        if (cb) cb(err);
        else reject(err);
      }
    };
    res.send = payload => {
      let parsed = payload;
      if (typeof payload === 'string') {
        try { parsed = JSON.parse(payload); } catch (_e) { /* raw text/html */ }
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

describe('Render Free Deployment & Fresh-Container Boot Verification', () => {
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

  it('1. Dockerfile, .dockerignore, and render.yaml are valid for Render Free Docker runtime', () => {
    const dockerfile = fs.readFileSync(path.join(ROOT_DIR, 'Dockerfile'), 'utf8');
    const dockerignore = fs.readFileSync(path.join(ROOT_DIR, '.dockerignore'), 'utf8');
    const renderYaml = fs.readFileSync(path.join(ROOT_DIR, 'render.yaml'), 'utf8');

    assert.match(dockerfile, /^FROM node:24-alpine/m);
    assert.match(dockerfile, /npm run build/);
    assert.match(dockerfile, /CMD \["node", "backend\/src\/server\.js"\]/);

    assert.match(dockerignore, /node_modules/);
    assert.match(dockerignore, /backend\/data\/\*\.sqlite/);
    assert.match(dockerignore, /frontend\/dist/);

    assert.match(renderYaml, /runtime:\s*docker/);
    assert.match(renderYaml, /plan:\s*free/);
    assert.match(renderYaml, /healthCheckPath:\s*\/api\/health/);
  });

  it('2. Fresh container startup auto-creates SQLite schema, seeds curriculum, and passes /api/health', async () => {
    assert.ok(fs.existsSync(freshDbPath), 'SQLite database file must be auto-created on first boot');

    const health = await dispatchExpress('GET', '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.body.status, 'ok');
    assert.equal(health.body.database, 'sqlite-ready');

    const notFoundApi = await dispatchExpress('GET', '/api/nonexistent-endpoint');
    assert.equal(notFoundApi.status, 404);
    assert.equal(notFoundApi.body.error, 'API endpoint not found');

    assert.equal(db.prepare('SELECT COUNT(*) AS c FROM d3_courses').get().c, 18);
    assert.equal(db.prepare('SELECT COUNT(*) AS c FROM d10_semesters').get().c, 8);
    assert.equal(db.prepare('SELECT COUNT(*) AS c FROM d10_academic_rules').get().c, 3);
    assert.equal(db.prepare('SELECT COUNT(*) AS c FROM d5_study_plans').get().c, 2);
  });

  it('3. All 4 demo accounts exist after fresh deployment, authenticate cleanly, and access their portals', async () => {
    const expectedAccounts = [
      { email: 'amir.student@aiu.edu.eg', name: 'Amir Emil',         role: 'STUDENT',       portalEndpoint: '/api/student/STU-01/progress' },
      { email: 'sara.delayed@aiu.edu.eg', name: 'Sara Khaled',       role: 'STUDENT',       portalEndpoint: '/api/student/STU-02/progress' },
      { email: 'advisor@aiu.edu.eg',      name: 'Dr. Tarek Mansour', role: 'ADVISOR',       portalEndpoint: '/api/advising/students' },
      { email: 'admin@aiu.edu.eg',        name: 'Rokaya Elbanna',    role: 'ADMINISTRATOR', portalEndpoint: '/api/admin/users' }
    ];

    for (const acc of expectedAccounts) {
      const loginRes = await dispatchExpress('POST', '/api/auth/login', {
        body: { email: acc.email, password: 'Password123!' }
      });
      assert.equal(loginRes.status, 200, `Login failed for ${acc.email}`);
      assert.equal(loginRes.body.user.name, acc.name);
      assert.equal(loginRes.body.user.role, acc.role);
      assert.ok(loginRes.body.token);

      const portalRes = await dispatchExpress('GET', acc.portalEndpoint, {
        token: loginRes.body.token
      });
      assert.equal(portalRes.status, 200, `Portal check failed on ${acc.portalEndpoint} for ${acc.email}`);
    }
  });

  it('4. Production frontend build (frontend/dist) and Clickable UI Prototype (prototype/index.html) are ready to serve', async () => {
    const distIndex = path.join(ROOT_DIR, 'frontend', 'dist', 'index.html');
    const distAssets = path.join(ROOT_DIR, 'frontend', 'dist', 'assets');
    const protoIndex = path.join(ROOT_DIR, 'prototype', 'index.html');

    assert.ok(fs.existsSync(distIndex), 'frontend/dist/index.html must exist after build');
    assert.ok(fs.existsSync(distAssets), 'frontend/dist/assets must exist after build');
    assert.ok(fs.readdirSync(distAssets).some(f => f.endsWith('.js')), 'Built JS bundle must exist');
    assert.ok(fs.readdirSync(distAssets).some(f => f.endsWith('.css')), 'Built CSS bundle must exist');
    assert.ok(fs.existsSync(protoIndex), 'prototype/index.html must exist');

    // Verify SPA fallback serves frontend/dist/index.html
    const spaRes = await dispatchExpress('GET', '/dashboard');
    assert.equal(spaRes.status, 200);
    assert.match(String(spaRes.body), /<div id="root"><\/div>/i);
  });
});
