import assert from 'node:assert/strict'
import { webcrypto } from 'node:crypto'
import { test } from 'node:test'
import { uuid } from './uuid.js'

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
// Mirrors a browser on plain HTTP (insecure context): getRandomValues exists, randomUUID does not.
const insecureCrypto = { randomUUID: undefined, getRandomValues: (array) => webcrypto.getRandomValues(array) }

test('falls back to getRandomValues and returns unique RFC 4122 v4 UUIDs', () => {
  const values = new Set()
  for (let index = 0; index < 5000; index += 1) {
    const value = uuid(insecureCrypto)
    assert.match(value, V4)
    values.add(value)
  }
  assert.equal(values.size, 5000)
})

test('uses the global crypto fallback when randomUUID is undefined', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'crypto')
  Object.defineProperty(globalThis, 'crypto', { value: insecureCrypto, configurable: true, writable: true })
  try {
    assert.match(uuid(), V4)
    assert.notEqual(uuid(), uuid())
  } finally { Object.defineProperty(globalThis, 'crypto', original) }
})

test('sets the version and variant bits even for all-zero or all-one random bytes', () => {
  assert.equal(uuid({ getRandomValues: (array) => array.fill(0) }), '00000000-0000-4000-8000-000000000000')
  assert.equal(uuid({ getRandomValues: (array) => array.fill(255) }), 'ffffffff-ffff-4fff-bfff-ffffffffffff')
})

test('prefers native randomUUID when available', () => {
  assert.equal(uuid({ randomUUID: () => 'native', getRandomValues: () => { throw new Error('unused') } }), 'native')
})

test('throws a readable error when no secure random source exists', () => {
  assert.throws(() => uuid({}), /المتصفح/)
})
