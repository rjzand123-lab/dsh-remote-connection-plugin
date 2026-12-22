// A successful probe is cached briefly, failures never are.
//
// A probe costs several ssh round trips (log scan, batched token verify, tunnel
// open, cookie exchange): measured ~2s warm and ~20s cold. Opening the pane and
// then clicking apply used to pay that cost twice for an unchanged answer.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getProbe, setProbe, dropProbe, clearProbes, setClock } from '../lib/probe-cache.js'

test('a stored probe is returned and can be dropped', () => {
  setClock(null)
  clearProbes()
  assert.equal(getProbe('demo'), undefined)
  setProbe('demo', { verdict: { state: 'same' } })
  assert.deepEqual(getProbe('demo'), { verdict: { state: 'same' } })
  dropProbe('demo')
  assert.equal(getProbe('demo'), undefined)
})

test('entries are per alias', () => {
  setClock(null)
  clearProbes()
  setProbe('a', { n: 1 })
  setProbe('b', { n: 2 })
  assert.deepEqual(getProbe('a'), { n: 1 })
  assert.deepEqual(getProbe('b'), { n: 2 })
  clearProbes()
})

test('an entry older than the TTL is not returned', () => {
  let clock = 1_000_000
  setClock(() => clock)
  clearProbes()
  setProbe('demo', { ok: true })
  clock += 59_000
  assert.deepEqual(getProbe('demo'), { ok: true }, 'still fresh at 59s')
  clock += 2_000
  assert.equal(getProbe('demo'), undefined, 'expired after 61s')
  setClock(null)
})

test('clearProbes empties every alias', () => {
  setClock(null)
  setProbe('a', { n: 1 })
  setProbe('b', { n: 2 })
  clearProbes()
  assert.equal(getProbe('a'), undefined)
  assert.equal(getProbe('b'), undefined)
})
