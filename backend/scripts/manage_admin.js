#!/usr/bin/env node
/**
 * Safe Administrator Account Recovery & Password Reset CLI Utility
 * Uses DegreePath's native SQLite connection and PBKDF2-SHA256 password hashing (database.js).
 *
 * Usage:
 *   node backend/scripts/manage_admin.js --restore
 *   node backend/scripts/manage_admin.js --set-password "<NewStrongPassword>"
 */

const { getDb, hashPassword, verifyPassword, DB_PATH } = require('../src/db/database');

const ADMIN_ID = 'USR-ADM-01';
const ADMIN_EMAIL = 'admin@aiu.edu.eg';
const ADMIN_NAME = 'Rokaya Elbanna';
const ADMIN_ROLE = 'ADMINISTRATOR';
const DEFAULT_DEMO_PASSWORD = 'Password123!';

function parseArgs(argv) {
  const args = { restore: false, newPassword: null };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--restore') {
      args.restore = true;
    } else if (a === '--set-password') {
      args.newPassword = argv[i + 1] || '';
      i += 1;
    }
  }
  if (!args.restore && args.newPassword === null) {
    args.restore = true;
  }
  return args;
}

function main() {
  const { restore, newPassword } = parseArgs(process.argv);
  if (newPassword !== null && newPassword.length < 6) {
    console.error('Error: Administrator password must be at least 6 characters long.');
    process.exit(1);
  }

  const db = getDb();
  const now = new Date().toISOString();

  // Locate existing demo admin by email (or canonical ID) without touching other users
  let existing = db.prepare('SELECT * FROM d1_users WHERE LOWER(email) = LOWER(?)').get(ADMIN_EMAIL);
  if (!existing) {
    existing = db.prepare('SELECT * FROM d1_users WHERE id = ?').get(ADMIN_ID);
  }

  if (!existing) {
    const pwToSet = newPassword || DEFAULT_DEMO_PASSWORD;
    const { salt, hash } = hashPassword(pwToSet);
    db.prepare(`
      INSERT INTO d1_users (id, email, name, password_salt, password_hash, role, active, failed_attempts, locked_until, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, 0, NULL, ?)
    `).run(ADMIN_ID, ADMIN_EMAIL, ADMIN_NAME, salt, hash, ADMIN_ROLE, now);
    db.prepare('INSERT INTO d10_audit_logs (admin_id, action, target_id, timestamp) VALUES (?, ?, ?, ?)')
      .run('SYSTEM-CLI', 'RESTORE_CREATE_ADMIN (ADMINISTRATOR)', ADMIN_ID, now);
    console.log(`[OK] Created active Administrator account: ${ADMIN_NAME} <${ADMIN_EMAIL}> (${ADMIN_ID})`);
  } else {
    if (restore || existing.role !== ADMIN_ROLE || !existing.active || existing.name !== ADMIN_NAME) {
      db.prepare(`
        UPDATE d1_users
        SET email = ?, name = ?, role = ?, active = 1, failed_attempts = 0, locked_until = NULL
        WHERE id = ?
      `).run(ADMIN_EMAIL, ADMIN_NAME, ADMIN_ROLE, existing.id);

      // Update any open session rows for this admin so stale non-admin roles do not persist
      db.prepare('UPDATE d1_sessions SET role = ? WHERE user_id = ?').run(ADMIN_ROLE, existing.id);

      db.prepare('INSERT INTO d10_audit_logs (admin_id, action, target_id, timestamp) VALUES (?, ?, ?, ?)')
        .run('SYSTEM-CLI', `RESTORE_ADMIN_ACCESS (was role=${existing.role}, active=${existing.active})`, existing.id, now);
      console.log(`[OK] Restored Administrator account: ${ADMIN_NAME} <${ADMIN_EMAIL}> (${existing.id}) -> role=${ADMIN_ROLE}, active=1`);
    }

    if (newPassword !== null) {
      const { salt, hash } = hashPassword(newPassword);
      db.prepare(`
        UPDATE d1_users
        SET password_salt = ?, password_hash = ?, failed_attempts = 0, locked_until = NULL
        WHERE id = ?
      `).run(salt, hash, existing.id);
      // Invalidate existing sessions after a password reset so clients re-authenticate with the new password
      db.prepare('DELETE FROM d1_sessions WHERE user_id = ?').run(existing.id);
      db.prepare('INSERT INTO d10_audit_logs (admin_id, action, target_id, timestamp) VALUES (?, ?, ?, ?)')
        .run('SYSTEM-CLI', 'RESET_ADMIN_PASSWORD', existing.id, now);
      console.log(`[OK] Updated PBKDF2-SHA256 password hash for ${ADMIN_EMAIL} and invalidated old sessions.`);
    }
  }

  const finalRow = db.prepare('SELECT id, email, name, role, active, failed_attempts, locked_until, password_salt, password_hash FROM d1_users WHERE LOWER(email) = LOWER(?)').get(ADMIN_EMAIL);
  const matchesDemoDefault = verifyPassword(DEFAULT_DEMO_PASSWORD, finalRow.password_salt, finalRow.password_hash);
  console.log(`Database: ${DB_PATH}`);
  console.log(`Verified Admin Row: id=${finalRow.id}, name="${finalRow.name}", email=${finalRow.email}, role=${finalRow.role}, active=${finalRow.active}, usesDefaultDemoPassword=${matchesDemoDefault}`);
}

main();
