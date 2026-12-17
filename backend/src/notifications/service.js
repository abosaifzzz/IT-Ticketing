import { createHash, randomUUID } from 'node:crypto'
import { enqueueTelegram } from './telegram.js'

export const NOTIFICATION_TYPES = Object.freeze({ NEW_TICKET: 'new_ticket', ASSIGNMENT: 'ticket_assignment', RESOLVED: 'ticket_resolved', REOPENED: 'ticket_reopened',
  // Employee-facing progress updates on their own tickets (migration 024).
  STARTED: 'ticket_started', PENDING: 'ticket_pending',
  // Migration 027.
  CANCELLED: 'ticket_cancelled' })

// Notifications produced by one ticket-history entry. An assignment/claim tells the engineer
// it was assigned to them and tells the employee an engineer has taken their ticket.
export function notificationTypesForHistory(entry) {
  if (entry.type === 'assignment' || entry.type === 'claim') return [NOTIFICATION_TYPES.ASSIGNMENT, NOTIFICATION_TYPES.STARTED]
  if (entry.type === 'resolution') return [NOTIFICATION_TYPES.RESOLVED]
  if (entry.type === 'reopened') return [NOTIFICATION_TYPES.REOPENED]
  if (entry.type === 'cancellation') return [NOTIFICATION_TYPES.CANCELLED]
  if (entry.type === 'status' && entry.status === 'pending') return [NOTIFICATION_TYPES.PENDING]
  return []
}

// The history entry ID is the deduplication key. A second notification type from the same
// entry gets a deterministic ID derived from it, so retries still cannot duplicate it.
export function notificationEventId(historyId, type) {
  if (type !== NOTIFICATION_TYPES.STARTED) return historyId
  const hash = createHash('sha256').update(`${historyId}:${type}`).digest('hex')
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`
}

const shorten = (text, max) => { const value = String(text ?? '').trim(); return value.length > max ? `${value.slice(0, max - 1)}…` : value }

export function notificationCopy(type, ticket) {
  const reference = ticket.reference ?? ticket.id
  const copy = {
    new_ticket: ['بلاغ جديد', `تم إنشاء البلاغ ${reference}: ${ticket.title}`],
    ticket_assignment: ['تم إسناد بلاغ إليك', `تم إسناد البلاغ ${reference}: ${ticket.title}`],
    ticket_resolved: ['تم حل البلاغ', `تم تسجيل حل البلاغ ${reference}`],
    ticket_reopened: ['أُعيد فتح البلاغ', `أفاد الموظف بأن مشكلة البلاغ ${reference} ما زالت موجودة`],
    ticket_started: ['بدأ العمل على بلاغك', ticket.assignedTechnician
      ? `تم إسناد بلاغك ${reference} إلى المهندس ${shorten(ticket.assignedTechnician, 120)} وجارٍ العمل عليه`
      : `تم إسناد بلاغك ${reference} إلى مهندس وجارٍ العمل عليه`],
    ticket_pending: ['تم تعليق بلاغك', ticket.pendingReason
      ? `تم تعليق البلاغ ${reference} مؤقتًا. السبب: ${shorten(ticket.pendingReason, 300)}`
      : `تم تعليق البلاغ ${reference} مؤقتًا`],
    ticket_cancelled: ['تم إلغاء البلاغ', ticket.cancellationReason
      ? `تم إلغاء البلاغ ${reference}${ticket.cancelledByName ? ` بواسطة ${shorten(ticket.cancelledByName, 120)}` : ''}. السبب: ${shorten(ticket.cancellationReason, 300)}`
      : `تم إلغاء البلاغ ${reference}`],
  }[type]
  if (!copy) throw new Error('Unsupported notification type')
  return copy
}

export async function lockNotificationAccount(connection, accountId) {
  await connection.execute('INSERT INTO notification_accounts (account_id, revision) VALUES (?, 0) ON DUPLICATE KEY UPDATE account_id = account_id', [accountId])
}

export async function advanceNotificationRevision(connection, accountId) {
  await connection.execute('UPDATE notification_accounts SET revision = revision + 1 WHERE account_id = ?', [accountId])
  const [[row]] = await connection.execute('SELECT CAST(revision AS CHAR) AS revision FROM notification_accounts WHERE account_id = ?', [accountId])
  return row.revision
}

// Called only by trusted ticket repositories, within their ticket transaction.
// The immutable activity ID is the event's deduplication key, across retries/processes.
// telegram: queue a Telegram copy for recipients who linked a chat (migration 028). appOrigin builds the ticket link.
export function createNotificationService({ telegram = false, appOrigin = null } = {}) {
  return {
    async record(connection, { eventId: historyId, type, ticket, now }) {
      const eventId = notificationEventId(historyId, type)
      const [title, message] = notificationCopy(type, ticket)
      try {
        await connection.execute('INSERT INTO notification_events (id, ticket_id, type, title, message, created_at) VALUES (?, ?, ?, ?, ?, ?)',
          [eventId, ticket.id, type, title, message, now])
      } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') return
        throw error
      }
      let predicate, values = []
      if (type === NOTIFICATION_TYPES.NEW_TICKET) predicate = "role IN ('technician', 'manager')"
      else if (type === NOTIFICATION_TYPES.ASSIGNMENT) {
        // The assignee: an engineer, or a manager the ticket was assigned to.
        predicate = "role IN ('technician', 'manager') AND id = ?"
        values = [ticket.assignedTechnicianId]
      } else if (type === NOTIFICATION_TYPES.RESOLVED) {
        // Both the submitting account and an employee named in an "on behalf" ticket are told.
        predicate = "(role = 'manager' OR id = ? OR (role = 'employee' AND id = ?))"
        values = [ticket.reporterAccountId, ticket.reporterUserId]
      } else if (type === NOTIFICATION_TYPES.CANCELLED) {
        // Managers, the assigned engineer and the employee accounts on the ticket.
        predicate = "(role = 'manager' OR (role = 'technician' AND id = ?) OR (role = 'employee' AND (id = ? OR id = ?)))"
        values = [ticket.assignedTechnicianId, ticket.reporterAccountId, ticket.reporterUserId]
      } else if (type === NOTIFICATION_TYPES.STARTED || type === NOTIFICATION_TYPES.PENDING) {
        // Only the employee accounts that own or are named on the ticket; IT-only tickets have none.
        predicate = "role = 'employee' AND (id = ? OR id = ?)"
        values = [ticket.reporterAccountId, ticket.reporterUserId]
      } else {
        predicate = "(role = 'manager' OR (role = 'technician' AND id = ?))"
        values = [ticket.assignedTechnicianId]
      }
      const [recipients] = await connection.execute(`SELECT id, role FROM users WHERE is_active = TRUE AND (${predicate}) ORDER BY id FOR SHARE`, values)
      // Stable per-account lock order serializes revision allocation and commits.
      // Unlike an auto-increment event cursor, a revision cannot commit out of order.
      for (const { id, role } of recipients) {
        await lockNotificationAccount(connection, id)
        const revision = await advanceNotificationRevision(connection, id)
        const notificationId = randomUUID()
        await connection.execute(`INSERT INTO notifications (id, event_id, recipient_id, created_revision, created_at) VALUES (?, ?, ?, ?, ?)`,
          [notificationId, eventId, id, revision, now])
        if (telegram) await enqueueTelegram(connection, { notificationId, accountId: id, role, title, message, ticketId: ticket.id, appOrigin, now, reporterName: ticket.reporterName, department: ticket.department })
      }
    },
  }
}
