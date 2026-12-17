// Telegram delivery of ticket notifications (migration 028).
//
// - A signed-in user asks for a one-time link code (valid 15 minutes, stored only as a hash) and opens
//   t.me/<bot>?start=<code>. The bot receives "/start <code>" and links that Telegram chat to the account.
// - When a ticket notification is recorded, enqueueTelegram() adds one outbox row per linked recipient in the
//   SAME transaction, so a rolled-back action never sends anything and a committed one is never lost.
// - The API process polls Telegram for updates (no public HTTPS webhook is needed) and drains the outbox.
// The bot token is read from TELEGRAM_BOT_TOKEN and is never logged.
import { createHash, randomBytes } from 'node:crypto'

const API = 'https://api.telegram.org'
const CODE_TTL_MS = 15 * 60 * 1000
const MAX_ATTEMPTS = 8
// Telegram is for IT staff only: engineers and managers. Employees keep in-app notifications.
export const TELEGRAM_ROLES = Object.freeze(['technician', 'manager'])
const portalPath = { technician: '/technician', manager: '/manager' }
const hash = (code) => createHash('sha256').update(code).digest('hex')
const clip = (text, max) => { const value = String(text ?? '').trim(); return value.length > max ? `${value.slice(0, max - 1)}…` : value }

export function telegramMessage({ title, message, ticketId, role, appOrigin, reporterName, department }) {
  const link = ticketId && portalPath[role] && appOrigin ? `\n\n${appOrigin}${portalPath[role]}/tickets/${ticketId}` : ''
  // Who the ticket is for, so engineers know the requester without opening the system.
  const requester = clip(reporterName, 160) ? `\n👤 ${clip(reporterName, 160)}${clip(department, 160) ? ` — ${clip(department, 160)}` : ''}` : ''
  return clip(`🔔 ${title}\n${message}${requester}${link}`, 3900)
}

// Called inside the notification transaction. Missing tables (migration not applied yet) must never break ticket work.
export async function enqueueTelegram(connection, { notificationId, accountId, role, title, message, ticketId, appOrigin, now, reporterName = null, department = null }) {
  if (!TELEGRAM_ROLES.includes(role)) return
  try {
    await connection.execute(`INSERT INTO telegram_outbox (notification_id, chat_id, message_text, next_attempt_at, created_at)
      SELECT ?, chat_id, ?, ?, ? FROM telegram_links WHERE account_id = ?`,
    [notificationId, telegramMessage({ title, message, ticketId, role, appOrigin, reporterName, department }), now, now, accountId])
  } catch (error) {
    if (error.code !== 'ER_NO_SUCH_TABLE') throw error
  }
}

export function createTelegramService({ pool, token, log = console }) {
  const enabled = Boolean(token)
  let botUsername = null, stopped = false, pollController = null, sendTimer = null, cleanupTimer = null

  async function call(method, body, { timeoutMs = 15000, signal } = {}) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    signal?.addEventListener('abort', () => controller.abort(), { once: true })
    try {
      const response = await fetch(`${API}/bot${token}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}), signal: controller.signal })
      const data = await response.json().catch(() => ({ ok: false, description: `HTTP ${response.status}` }))
      if (!data.ok) { const error = new Error(clip(data.description ?? 'Telegram error', 200)); error.telegramCode = data.error_code; error.retryAfter = data.parameters?.retry_after; throw error }
      return data.result
    } finally { clearTimeout(timer) }
  }

  const reply = (chatId, text) => call('sendMessage', { chat_id: chatId, text, disable_web_page_preview: true }).catch((error) => log.error('Telegram reply failed:', error.message))

  async function handleUpdate(update) {
    const msg = update.message
    if (!msg?.chat || msg.chat.type !== 'private' || typeof msg.text !== 'string') return
    const chatId = msg.chat.id, text = msg.text.trim()
    const name = clip([msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ') + (msg.from?.username ? ` (@${msg.from.username})` : ''), 160) || null
    const start = /^\/start(?:@\w+)?\s+([A-Za-z0-9_-]{16,64})$/.exec(text)
    if (start) {
      const connection = await pool.getConnection()
      try {
        await connection.beginTransaction()
        const [[code]] = await connection.execute('SELECT account_id FROM telegram_link_codes WHERE code_hash = ? AND expires_at > ? FOR UPDATE', [hash(start[1]), new Date()])
        const [[user]] = code ? await connection.execute('SELECT id, full_name, role, is_active FROM users WHERE id = ? FOR SHARE', [code.account_id]) : [[]]
        if (!code || !user?.is_active || !TELEGRAM_ROLES.includes(user.role)) { await connection.rollback(); await reply(chatId, 'رابط الربط غير صالح أو انتهت صلاحيته. افتح صفحة الإشعارات في النظام واضغط «ربط تيليجرام» مرة أخرى.'); return }
        await connection.execute('DELETE FROM telegram_link_codes WHERE account_id = ?', [user.id])
        // One chat per account and one account per chat: a chat that was linked elsewhere moves here.
        await connection.execute('DELETE FROM telegram_links WHERE chat_id = ? OR account_id = ?', [chatId, user.id])
        await connection.execute('INSERT INTO telegram_links (account_id, chat_id, telegram_name, linked_at) VALUES (?, ?, ?, ?)', [user.id, chatId, name, new Date()])
        await connection.commit()
        await reply(chatId, `✅ تم ربط حسابك (${user.full_name}) بنظام الدعم الفني.\nستصلك هنا إشعارات البلاغات.\nلإيقافها أرسل /stop أو ألغِ الربط من صفحة الإشعارات في النظام.`)
      } catch (error) { await connection.rollback().catch(() => {}); throw error } finally { connection.release() }
      return
    }
    if (/^\/stop(?:@\w+)?$/.test(text)) {
      const [result] = await pool.execute('DELETE FROM telegram_links WHERE chat_id = ?', [chatId])
      await reply(chatId, result.affectedRows ? 'تم إيقاف الإشعارات وإلغاء ربط حسابك.' : 'هذه المحادثة غير مرتبطة بأي حساب.')
      return
    }
    await reply(chatId, 'هذا البوت يرسل إشعارات نظام الدعم الفني فقط.\nللربط: افتح صفحة الإشعارات في النظام واضغط «ربط تيليجرام».\nلإيقاف الإشعارات أرسل /stop')
  }

  async function pollLoop() {
    while (!stopped) {
      try {
        const [[state]] = await pool.query('SELECT update_offset FROM telegram_state WHERE id = 1')
        pollController = new AbortController()
        const updates = await call('getUpdates', { offset: Number(state?.update_offset ?? 0), timeout: 25, allowed_updates: ['message'] }, { timeoutMs: 35000, signal: pollController.signal })
        for (const update of updates) {
          try { await handleUpdate(update) } catch (error) { log.error('Telegram update failed:', error.message) }
          await pool.execute('UPDATE telegram_state SET update_offset = ? WHERE id = 1', [update.update_id + 1])
        }
      } catch (error) {
        if (stopped) return
        log.error('Telegram polling error:', error.message)
        await new Promise((resolve) => setTimeout(resolve, error.retryAfter ? error.retryAfter * 1000 : 10000))
      }
    }
  }

  async function drainOutbox() {
    if (stopped) return
    try {
      const [rows] = await pool.query('SELECT id, chat_id, message_text, attempts FROM telegram_outbox WHERE sent_at IS NULL AND failed_at IS NULL AND next_attempt_at <= ? ORDER BY id LIMIT 20', [new Date()])
      for (const row of rows) {
        if (stopped) return
        try {
          await call('sendMessage', { chat_id: row.chat_id, text: row.message_text, disable_web_page_preview: true })
          await pool.execute('UPDATE telegram_outbox SET sent_at = ?, attempts = attempts + 1 WHERE id = ?', [new Date(), row.id])
        } catch (error) {
          const attempts = row.attempts + 1
          // 403: the user blocked the bot. 400 "chat not found": the chat is gone. Both end the link.
          const permanent = error.telegramCode === 403 || (error.telegramCode === 400 && /chat not found/i.test(error.message))
          if (permanent) await pool.execute('DELETE FROM telegram_links WHERE chat_id = ?', [row.chat_id])
          const delayMs = error.retryAfter ? error.retryAfter * 1000 : Math.min(2 ** attempts * 5000, 30 * 60 * 1000)
          await pool.execute('UPDATE telegram_outbox SET attempts = ?, last_error = ?, next_attempt_at = ?, failed_at = ? WHERE id = ?',
            [attempts, clip(error.message, 255), new Date(Date.now() + delayMs), permanent || attempts >= MAX_ATTEMPTS ? new Date() : null, row.id])
          if (error.retryAfter) break
        }
      }
    } catch (error) {
      if (error.code !== 'ER_NO_SUCH_TABLE') log.error('Telegram send error:', error.message)
    } finally {
      if (!stopped) sendTimer = setTimeout(drainOutbox, 3000)
    }
  }

  async function cleanup() {
    try {
      await pool.execute('DELETE FROM telegram_outbox WHERE created_at < ? AND (sent_at IS NOT NULL OR failed_at IS NOT NULL)', [new Date(Date.now() - 30 * 24 * 3600 * 1000)])
      await pool.execute('DELETE FROM telegram_link_codes WHERE expires_at < ?', [new Date()])
    } catch (error) { if (error.code !== 'ER_NO_SUCH_TABLE') log.error('Telegram cleanup error:', error.message) }
  }

  return {
    enabled,
    async start() {
      if (!enabled) return
      try {
        botUsername = (await call('getMe')).username
        await call('deleteWebhook', {}).catch(() => {})
        log.log(`Telegram notifications enabled (@${botUsername})`)
      } catch (error) {
        log.error('Telegram disabled, bot token rejected or Telegram unreachable:', error.message)
        return
      }
      pollLoop()
      drainOutbox()
      cleanup()
      cleanupTimer = setInterval(cleanup, 6 * 3600 * 1000)
    },
    stop() { stopped = true; pollController?.abort(); clearTimeout(sendTimer); clearInterval(cleanupTimer) },
    async status(accountId) {
      const [[link]] = await pool.execute('SELECT telegram_name AS telegramName, linked_at AS linkedAt FROM telegram_links WHERE account_id = ?', [accountId])
      return { enabled: Boolean(enabled && botUsername), linked: Boolean(link), telegramName: link?.telegramName ?? null, linkedAt: link?.linkedAt ?? null, botUsername }
    },
    async createLink(accountId) {
      if (!enabled || !botUsername) { const error = new Error('Telegram is not configured'); error.status = 503; throw error }
      const code = randomBytes(24).toString('base64url')
      await pool.execute('DELETE FROM telegram_link_codes WHERE account_id = ?', [accountId])
      await pool.execute('INSERT INTO telegram_link_codes (code_hash, account_id, expires_at) VALUES (?, ?, ?)', [hash(code), accountId, new Date(Date.now() + CODE_TTL_MS)])
      return { url: `https://t.me/${botUsername}?start=${code}`, expiresInMinutes: CODE_TTL_MS / 60000 }
    },
    async unlink(accountId) {
      const [[link]] = await pool.execute('SELECT chat_id FROM telegram_links WHERE account_id = ?', [accountId])
      await pool.execute('DELETE FROM telegram_links WHERE account_id = ?', [accountId])
      if (link) await reply(link.chat_id, 'تم إلغاء ربط حسابك من النظام. لن تصلك إشعارات هنا بعد الآن.')
      return { linked: false }
    },
  }
}
