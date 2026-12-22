// The base the shell authenticates against must be an origin without a trailing
// slash, because the ready URL is built as `${base}/?token=…`.
import assert from 'node:assert/strict'

const cases = [
  ['http://127.0.0.1:3080/?token=x', 'http://127.0.0.1:3080'],
  ['http://127.0.0.1:3080/', 'http://127.0.0.1:3080'],
  ['http://127.0.0.1:3080', 'http://127.0.0.1:3080'],
]

for (const [input, expected] of cases) {
  const base = input.replace(/\?.*$/, '').replace(/\/+$/, '')
  assert.equal(base, expected)
  assert.equal(base + '/?token=' + encodeURIComponent('a b'), expected + '/?token=a%20b')
}

console.log('base normalization OK')
