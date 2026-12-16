const crypto = require('crypto');
const { hashPassword, verifyPassword } = require('../db/database');

/**
 * SS-01 Authentication Service (Owner: Amir Emil)
 * Implements IAuth: login, logout, changePassword, getRole, createAccount, setAccountActive, updateRole
 * Covers FR-01.1, FR-01.2, FR-01.3, FR-17.3, FR-21.2, FR-21.3, FR-21.4, NFR-05
 */
class AuthManager {
  constructor(db) {
    this.db = db;
  }

  login(email, password) {
    if (!email || !password) {
      throw new Error('Email and password are required');
    }
    const user = this.db.prepare('SELECT * FROM d1_users WHERE LOWER(email) = LOWER(?)').get(email.trim());
    if (!user) {
      throw new Error('Email or password is incorrect');
    }
    if (!user.active) {
      throw new Error('This account is disabled. Contact the administrator');
    }
    if (user.locked_until && new Date(user.locked_until) > new Date()) {
      throw new Error('Account temporarily locked after 5 failed attempts. Please try again in 15 minutes');
    }

    const valid = verifyPassword(password, user.password_salt, user.password_hash);
    if (!valid) {
      const attempts = (user.failed_attempts || 0) + 1;
      const lockUntil = attempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null;
      this.db.prepare('UPDATE d1_users SET failed_attempts = ?, locked_until = ? WHERE id = ?')
        .run(attempts, lockUntil, user.id);
      if (attempts >= 5) {
        throw new Error('Too many failed login attempts. Account locked for 15 minutes');
      }
      throw new Error('Email or password is incorrect');
    }

    this.db.prepare('UPDATE d1_users SET failed_attempts = 0, locked_until = NULL WHERE id = ?').run(user.id);
    const token = crypto.randomBytes(24).toString('hex');
    this.db.prepare('INSERT INTO d1_sessions (token, user_id, role, created_at) VALUES (?, ?, ?, ?)')
      .run(token, user.id, user.role, new Date().toISOString());

    const student = user.role === 'STUDENT'
      ? this.db.prepare('SELECT student_id FROM d2_student_profiles WHERE user_id = ?').get(user.id)
      : null;

    return {
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        studentId: student ? student.student_id : null
      }
    };
  }

  logout(token) {
    if (token) {
      this.db.prepare('DELETE FROM d1_sessions WHERE token = ?').run(token);
    }
    return true;
  }

  changePassword(userId, oldPassword, newPassword) {
    if (!oldPassword || !newPassword || newPassword.length < 6) {
      throw new Error('New password must be at least 6 characters');
    }
    const user = this.db.prepare('SELECT * FROM d1_users WHERE id = ?').get(userId);
    if (!user) throw new Error('User not found');
    if (!verifyPassword(oldPassword, user.password_salt, user.password_hash)) {
      throw new Error('Current password is incorrect');
    }
    const { salt, hash } = hashPassword(newPassword);
    this.db.prepare('UPDATE d1_users SET password_salt = ?, password_hash = ? WHERE id = ?').run(salt, hash, userId);
    return true;
  }

  getSessionUser(token) {
    if (!token) return null;
    const row = this.db.prepare(`
      SELECT u.id, u.email, u.name, u.role, u.active, sp.student_id AS studentId
      FROM d1_sessions s
      JOIN d1_users u ON u.id = s.user_id
      LEFT JOIN d2_student_profiles sp ON sp.user_id = u.id
      WHERE s.token = ?
    `).get(token);
    if (!row || !row.active) return null;
    return row;
  }

  getRole(userId) {
    const u = this.db.prepare('SELECT role FROM d1_users WHERE id = ? AND active = 1').get(userId);
    return u ? u.role : null;
  }

  createAccount(email, name, role, password = 'Password123!', extraStudent = null) {
    const supported = ['STUDENT', 'ADVISOR', 'ADMINISTRATOR'];
    if (!supported.includes(role)) throw new Error(`Unsupported role: ${role}`);
    if (!email || !name) throw new Error('Email and name are required');
    const exists = this.db.prepare('SELECT id FROM d1_users WHERE LOWER(email) = LOWER(?)').get(email.trim());
    if (exists) throw new Error('An account with this email already exists');

    const id = `USR-${role.slice(0, 3)}-${Date.now().toString().slice(-4)}`;
    const { salt, hash } = hashPassword(password);
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO d1_users (id, email, name, password_salt, password_hash, role, active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?)
    `).run(id, email.trim(), name.trim(), salt, hash, role, now);

    if (role === 'STUDENT') {
      const stuCount = this.db.prepare('SELECT COUNT(*) AS c FROM d2_student_profiles').get().c + 1;
      const stuId = `STU-0${stuCount}`;
      const uniId = (extraStudent && extraStudent.universityId) || `2410${1000 + stuCount}`;
      const track = (extraStudent && extraStudent.track) || 'Software Systems';
      const advisorId = (extraStudent && extraStudent.advisorId) || 'USR-ADV-01';
      this.db.prepare(`
        INSERT INTO d2_student_profiles (student_id, user_id, university_id, name, email, phone, program_id, track, level, expected_grad_semester, advisor_id)
        VALUES (?, ?, ?, ?, ?, '', 'CSE-BSC', ?, 1, 'Spring-2029', ?)
      `).run(stuId, id, uniId, name.trim(), email.trim(), track, advisorId);
    }
    return id;
  }

  setAccountActive(userId, active) {
    const info = this.db.prepare('UPDATE d1_users SET active = ? WHERE id = ?').run(active ? 1 : 0, userId);
    if (!active) {
      this.db.prepare('DELETE FROM d1_sessions WHERE user_id = ?').run(userId);
    }
    return info.changes > 0;
  }

  updateRole(userId, role) {
    const supported = ['STUDENT', 'ADVISOR', 'ADMINISTRATOR'];
    if (!supported.includes(role)) throw new Error(`Unsupported role: ${role}`);
    const info = this.db.prepare('UPDATE d1_users SET role = ? WHERE id = ?').run(role, userId);
    return info.changes > 0;
  }

  listAllUsers() {
    return this.db.prepare(`
      SELECT u.id, u.email, u.name, u.role, u.active, u.created_at, sp.student_id AS studentId, sp.university_id AS universityId
      FROM d1_users u
      LEFT JOIN d2_student_profiles sp ON sp.user_id = u.id
      ORDER BY u.created_at ASC
    `).all();
  }
}

class AuthController {
  constructor(authManager) {
    this.auth = authManager;
  }
}

module.exports = { AuthManager, AuthController };
