import assert from 'node:assert/strict'
import { test } from 'node:test'
import { enqueueTelegram, telegramMessage } from '../src/notifications/telegram.js'

test('telegram message links each role to its own ticket page and stays within the Telegram limit', () => {
  const base = { title: 'تم إلغاء البلاغ', message: 'تم إلغاء البلاغ IT5', ticketId: 'abc', appOrigin: 'http://helpdesk.local' }
  assert.equal(telegramMessage({ ...base, role: 'technician' }), '🔔 تم إلغاء البلاغ\nتم إلغاء البلاغ IT5\n\nhttp://helpdesk.local/technician/tickets/abc')
  assert.match(telegramMessage({ ...base, role: 'technician' }), /\/technician\/tickets\/abc$/)
  assert.match(telegramMessage({ ...base, role: 'manager' }), /\/manager\/tickets\/abc$/)
  assert.doesNotMatch(telegramMessage({ ...base, ticketId: null, role: 'manager' }), /http/)
  assert.ok(telegramMessage({ ...base, message: 'x'.repeat(9000), role: 'manager' }).length <= 3900)
})

test('telegram queueing never breaks ticket work before migration 028 is applied', async () => {
  const missing = { execute: async () => { throw Object.assign(new Error('missing'), { code: 'ER_NO_SUCH_TABLE' }) } }
  await assert.doesNotReject(enqueueTelegram(missing, { notificationId: 'n', accountId: 'a', role: 'manager', title: 't', message: 'm', now: new Date() }))
  const broken = { execute: async () => { throw Object.assign(new Error('boom'), { code: 'ER_LOCK_DEADLOCK' }) } }
  await assert.rejects(enqueueTelegram(broken, { notificationId: 'n', accountId: 'a', role: 'manager', title: 't', message: 'm', now: new Date() }), /boom/)
})

test('telegram is for engineers and managers only: employee notifications are never queued', async () => {
  let calls = 0
  const connection = { execute: async () => { calls++; return [{}] } }
  await enqueueTelegram(connection, { notificationId: 'n', accountId: 'a', role: 'employee', title: 't', message: 'm', now: new Date() })
  assert.equal(calls, 0)
  for (const role of ['technician', 'manager']) await enqueueTelegram(connection, { notificationId: 'n', accountId: 'a', role, title: 't', message: 'm', now: new Date() })
  assert.equal(calls, 2)
})

test('telegram message names the employee and department of the ticket', () => {
  const text = telegramMessage({ title: 'بلاغ جديد', message: 'تم إنشاء البلاغ IT7: الطابعة لا تعمل', ticketId: 'x', role: 'manager', appOrigin: 'http://h', reporterName: 'أحمد علي', department: 'الأشعة' })
  assert.equal(text, '🔔 بلاغ جديد\nتم إنشاء البلاغ IT7: الطابعة لا تعمل\n👤 أحمد علي — الأشعة\n\nhttp://h/manager/tickets/x')
  assert.doesNotMatch(telegramMessage({ title: 't', message: 'm', role: 'manager', reporterName: '' }), /👤/)
  assert.match(telegramMessage({ title: 't', message: 'm', role: 'manager', reporterName: 'مدير عام' }), /👤 مدير عام$/)
})
