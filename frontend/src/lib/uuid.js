// RFC 4122 version 4 UUID that also works outside secure contexts.
// crypto.randomUUID() exists only on HTTPS or localhost; the app is also reached over
// plain HTTP on the hospital LAN, where only crypto.getRandomValues() is available.
export function uuid(cryptoImpl = globalThis.crypto) {
  if (typeof cryptoImpl?.randomUUID === 'function') return cryptoImpl.randomUUID()
  if (typeof cryptoImpl?.getRandomValues !== 'function') throw new Error('لا يدعم هذا المتصفح توليد معرّفات آمنة. حدّث المتصفح أو تواصل مع قسم تكنولوجيا المعلومات.')
  const bytes = cryptoImpl.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40 // version 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80 // RFC 4122 variant (10xx)
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
