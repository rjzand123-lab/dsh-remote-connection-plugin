// A launch token lives only in the remote process memory and is printed once,
// so a URL that does not authenticate must never be accepted as a fallback.
import assert from 'node:assert/strict'
import { test } from 'node:test'

// Mirrors the acceptance rule in waitForUrl: only a verified 200 wins.
function pick(candidates, verify) {
  for (const url of candidates) {
    if (verify(url) === '200') return url
  }
  return ''
}

test('accepts only a verified candidate', () => {
  const urls = ['http://127.0.0.1:3080/?token=stale', 'http://127.0.0.1:3080/?token=fresh']
  const result = pick(urls, (u) => (u.includes('fresh') ? '200' : '401'))
  assert.equal(result, urls[1])
})

test('returns nothing when every token is stale', () => {
  assert.equal(pick(['http://127.0.0.1:3080/?token=a'], () => '401'), '')
})

test('never accepts an unverifiable candidate', () => {
  // curl failed (empty status): the old code returned this URL and failed later.
  assert.equal(pick(['http://127.0.0.1:3080/?token=a'], () => ''), '')
})

test('reports no URL for an empty candidate list', () => {
  assert.equal(pick([], () => '200'), '')
})
