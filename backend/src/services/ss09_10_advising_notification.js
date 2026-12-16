/**
 * SS-09 Advising Service & SS-10 Notification Service
 * (Owner: Menna Emad — PM2 Section 1.4.5, 2.5, 3.4.5, 4.5)
 * Managers: AlertManager, DispatchManager, InboxManager + AdvisingManager
 * SOLID Hierarchy: IMessageTemplate -> AcademicAlertTemplate, PlanDecisionTemplate, FeedbackNoticeTemplate
 */

// ==================== SOLID: IMessageTemplate Implementations (OCP & LSP) ====================
class AcademicAlertTemplate {
  matches(type) {
    return type === 'ACADEMIC_ALERT';
  }
  renderSubject() {
    return '[DegreePath Alert] Academic Advisor Alert Issued';
  }
  renderBody(msg) {
    return `Academic Alert from your Advisor: ${msg}. Please review your study plan and schedule an advising check-in.`;
  }
}

class PlanDecisionTemplate {
  matches(type) {
    return type === 'PLAN_APPROVED' || type === 'PLAN_REJECTED';
  }
  renderSubject(type) {
    return type === 'PLAN_APPROVED'
      ? '[DegreePath] Your Study Plan Was Approved'
      : '[DegreePath] Action Needed: Your Study Plan Was Returned';
  }
  renderBody(msg) {
    return `Advisor study-plan review update: ${msg}`;
  }
}

class FeedbackNoticeTemplate {
  matches(type) {
    return type === 'PLAN_FEEDBACK';
  }
  renderSubject() {
    return '[DegreePath] New Advisor Feedback on Your Study Plan';
  }
  renderBody(msg) {
    return `Your Academic Advisor left new guidance on your study plan: "${msg}"`;
  }
}

// ==================== External Notification System Gateway (INotificationGateway) ====================
class ExternalNotificationGateway {
  constructor() {
    this.simulateFailure = false; // Can be toggled in demo to show FR-20.2 failure & retry!
  }
  sendEmail(email, _subject, _body) {
    if (!email || this.simulateFailure) {
      return false;
    }
    return true;
  }
}

// ==================== NotificationDB Repository (INotificationDB) ====================
class NotificationDB {
  constructor(db) {
    this.db = db;
  }
  saveAlert(alert) {
    this.db.prepare(`
      INSERT INTO d9_alerts (alert_id, advisor_id, student_id, category, reason, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(alert.id, alert.advisorId, alert.studentId, alert.category, alert.reason, alert.status, alert.createdAt, alert.createdAt);
    return alert.id;
  }
  findAlerts(advisorId) {
    return this.db.prepare(`
      SELECT a.*, sp.name AS student_name, sp.university_id
      FROM d9_alerts a
      LEFT JOIN d2_student_profiles sp ON sp.student_id = a.student_id
      WHERE a.advisor_id = ?
      ORDER BY a.created_at DESC
    `).all(advisorId);
  }
  updateAlertStatus(alertId, status) {
    const allowed = ['OPEN', 'ACKNOWLEDGED', 'RESOLVED'];
    if (!allowed.includes(status)) throw new Error(`Invalid alert status: ${status}`);
    const res = this.db.prepare('UPDATE d9_alerts SET status = ?, updated_at = ? WHERE alert_id = ?')
      .run(status, new Date().toISOString(), alertId);
    return res.changes > 0;
  }
  saveNotification(item) {
    this.db.prepare(`
      INSERT INTO d9_notifications (notification_id, student_id, notif_type, subject, body, recipient_email, delivery_status, unread, sent_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(notification_id) DO UPDATE SET
        delivery_status = excluded.delivery_status,
        sent_at = excluded.sent_at
    `).run(
      item.id,
      item.studentId,
      item.type,
      item.subject,
      item.body,
      item.email,
      item.deliveryStatus,
      item.unread ? 1 : 0,
      item.sentAt
    );
  }
  findNotifications(studentId) {
    return this.db.prepare('SELECT * FROM d9_notifications WHERE student_id = ? ORDER BY sent_at DESC').all(studentId);
  }
  markRead(notificationId) {
    return this.db.prepare('UPDATE d9_notifications SET unread = 0 WHERE notification_id = ?').run(notificationId).changes > 0;
  }
  findFailed() {
    return this.db.prepare("SELECT * FROM d9_notifications WHERE delivery_status = 'FAILED_RETRY'").all();
  }
}

// ==================== SS-10 Level 2/3 Managers ====================
class DispatchManager {
  constructor(profileManager, gateway, notifDB) {
    this.student = profileManager;
    this.gateway = gateway;
    this.notifDB = notifDB;
    this.templates = [
      new AcademicAlertTemplate(),
      new PlanDecisionTemplate(),
      new FeedbackNoticeTemplate()
    ];
  }

  notify(studentId, type, message) {
    const email = this.student.getStudentEmail(studentId) || 'unknown@aiu.edu.eg';
    const tpl = this.templates.find(t => t.matches(type)) || this.templates[0];
    const subject = tpl.renderSubject(type);
    const body = tpl.renderBody(message);

    const delivered = this.gateway.sendEmail(email, subject, body);
    const id = `NTF-${Date.now().toString().slice(-5)}-${Math.floor(Math.random() * 90 + 10)}`;
    const deliveryStatus = delivered ? 'DELIVERED' : 'FAILED_RETRY';

    this.notifDB.saveNotification({
      id,
      studentId,
      type,
      subject,
      body,
      email,
      deliveryStatus,
      unread: true,
      sentAt: new Date().toISOString()
    });

    return { notificationId: id, delivered, deliveryStatus };
  }

  retryFailed() {
    const failed = this.notifDB.findFailed();
    let retriedCount = 0;
    for (const item of failed) {
      const ok = this.gateway.sendEmail(item.recipient_email, item.subject, item.body);
      if (ok) {
        this.notifDB.saveNotification({
          id: item.notification_id,
          studentId: item.student_id,
          type: item.notif_type,
          subject: item.subject,
          body: item.body,
          email: item.recipient_email,
          deliveryStatus: 'DELIVERED',
          unread: !!item.unread,
          sentAt: new Date().toISOString()
        });
        retriedCount++;
      }
    }
    return { attempted: failed.length, delivered: retriedCount };
  }
}

class AlertManager {
  constructor(profileManager, dispatchManager, notifDB) {
    this.student = profileManager;
    this.dispatch = dispatchManager;
    this.notifDB = notifDB;
  }

  createAlert(advisorId, studentId, category, reason) {
    if (!category || !reason || !String(reason).trim()) {
      throw new Error('Alert category and reason are required (FR-20.1)');
    }
    if (!this.student.isAssigned(advisorId, studentId)) {
      throw new Error('Access denied: this student is not assigned to you (FR-17.2)');
    }
    const id = `ALT-${Date.now().toString().slice(-5)}`;
    const now = new Date().toISOString();
    this.notifDB.saveAlert({
      id,
      advisorId,
      studentId,
      category,
      reason: reason.trim(),
      status: 'OPEN',
      createdAt: now
    });
    const dispatchRes = this.dispatch.notify(studentId, 'ACADEMIC_ALERT', `[${category}] ${reason.trim()}`);
    return { alertId: id, ...dispatchRes };
  }

  getAlerts(advisorId) {
    return this.notifDB.findAlerts(advisorId);
  }

  updateStatus(alertId, status) {
    return this.notifDB.updateAlertStatus(alertId, status);
  }
}

class InboxManager {
  constructor(notifDB) {
    this.notifDB = notifDB;
  }
  getNotifications(studentId) {
    return this.notifDB.findNotifications(studentId);
  }
  markAsRead(notificationId) {
    return this.notifDB.markRead(notificationId);
  }
}

// ==================== SS-09 Advising Service (FR-17, FR-18, FR-19) ====================
class AdvisingManager {
  constructor(db, authManager, profileManager, progressManager, planValidation, delayManager, dispatchManager) {
    this.db = db;
    this.auth = authManager;
    this.profiles = profileManager;
    this.progress = progressManager;
    this.plans = planValidation;
    this.delays = delayManager;
    this.dispatch = dispatchManager;
  }

  _ensureAdvisor(advisorId) {
    const role = this.auth.getRole(advisorId);
    if (role !== 'ADVISOR') {
      throw new Error('Access denied: Advisor role required (FR-17.3)');
    }
  }

  getAssignedStudentsWithMonitoring(advisorId) {
    this._ensureAdvisor(advisorId);
    const students = this.profiles.getAssignedStudents(advisorId);
    return students.map(s => {
      const prog = this.progress.getProgress(s.student_id);
      const delayInfo = this.delays.detect(s.student_id);
      return {
        ...s,
        progress: prog,
        prediction: delayInfo
      };
    });
  }

  getPlansForReview(advisorId) {
    this._ensureAdvisor(advisorId);
    return this.plans.getSubmittedPlansForAdvisor(advisorId);
  }

  approvePlan(advisorId, planId) {
    this._ensureAdvisor(advisorId);
    const plan = this.db.prepare('SELECT * FROM d5_study_plans WHERE plan_id = ?').get(planId);
    if (!plan) throw new Error('Study plan not found');
    if (!this.profiles.isAssigned(advisorId, plan.student_id)) {
      throw new Error('Access denied: student is not assigned to this advisor');
    }
    if (plan.status !== 'SUBMITTED') {
      throw new Error('This plan was already reviewed or is not in Submitted status');
    }
    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE d5_study_plans SET status = 'APPROVED', reviewed_by = ?, reviewed_at = ?, rejection_reason = ''
      WHERE plan_id = ?
    `).run(advisorId, now, planId);

    this.db.prepare(`
      INSERT INTO d8_plan_decisions (decision_id, plan_id, advisor_id, student_id, decision, reason, decided_at)
      VALUES (?, ?, ?, ?, 'APPROVED', '', ?)
    `).run(`DEC-${Date.now().toString().slice(-5)}`, planId, advisorId, plan.student_id, now);

    const notif = this.dispatch.notify(plan.student_id, 'PLAN_APPROVED', `Your study plan "${plan.name}" has been APPROVED.`);
    return { planId, status: 'APPROVED', notification: notif };
  }

  rejectPlan(advisorId, planId, reason) {
    this._ensureAdvisor(advisorId);
    if (!reason || !String(reason).trim()) {
      throw new Error('A rejection reason is required when rejecting a study plan (FR-18.2)');
    }
    const plan = this.db.prepare('SELECT * FROM d5_study_plans WHERE plan_id = ?').get(planId);
    if (!plan) throw new Error('Study plan not found');
    if (!this.profiles.isAssigned(advisorId, plan.student_id)) {
      throw new Error('Access denied: student is not assigned to this advisor');
    }
    if (plan.status !== 'SUBMITTED') {
      throw new Error('This plan was already reviewed or is not in Submitted status');
    }
    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE d5_study_plans SET status = 'REJECTED', reviewed_by = ?, reviewed_at = ?, rejection_reason = ?
      WHERE plan_id = ?
    `).run(advisorId, now, reason.trim(), planId);

    this.db.prepare(`
      INSERT INTO d8_plan_decisions (decision_id, plan_id, advisor_id, student_id, decision, reason, decided_at)
      VALUES (?, ?, ?, ?, 'REJECTED', ?, ?)
    `).run(`DEC-${Date.now().toString().slice(-5)}`, planId, advisorId, plan.student_id, reason.trim(), now);

    const notif = this.dispatch.notify(plan.student_id, 'PLAN_REJECTED', `Your study plan "${plan.name}" was returned for revision. Reason: ${reason.trim()}`);
    return { planId, status: 'REJECTED', notification: notif };
  }

  addFeedback(advisorId, planId, comment) {
    this._ensureAdvisor(advisorId);
    if (!comment || !String(comment).trim()) {
      throw new Error('Feedback comment cannot be empty (FR-18.3)');
    }
    const plan = this.db.prepare('SELECT * FROM d5_study_plans WHERE plan_id = ?').get(planId);
    if (!plan) throw new Error('Study plan not found');
    if (!this.profiles.isAssigned(advisorId, plan.student_id)) {
      throw new Error('Access denied: student is not assigned to this advisor');
    }
    const id = `FDB-${Date.now().toString().slice(-5)}`;
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO d8_plan_feedback (feedback_id, plan_id, advisor_id, student_id, comment, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, planId, advisorId, plan.student_id, comment.trim(), now);

    this.dispatch.notify(plan.student_id, 'PLAN_FEEDBACK', comment.trim());
    return { feedbackId: id, planId, comment: comment.trim(), createdAt: now };
  }
}

class AlertController { constructor(mgr) { this.alerts = mgr; } }
class DispatchController { constructor(mgr) { this.dispatch = mgr; } }
class InboxController { constructor(mgr) { this.inbox = mgr; } }

module.exports = {
  AcademicAlertTemplate, PlanDecisionTemplate, FeedbackNoticeTemplate,
  ExternalNotificationGateway, NotificationDB,
  DispatchManager, AlertManager, InboxManager, AdvisingManager,
  AlertController, DispatchController, InboxController
};
