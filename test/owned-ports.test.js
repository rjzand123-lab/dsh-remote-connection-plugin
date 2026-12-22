// Ports to forward come from PROCESS OWNERSHIP, not from per-plugin knowledge.
//
// The old approach probed wallpaper-engine's /media-origin and parsed the URL it
// advertised. That works until a plugin is renamed, a second one starts serving
// its own media, or a third one listens somewhere else — each of which needed
// another patch. Ownership is a rule instead of a list: whatever the remote dsh
// process listens on gets forwarded, and every other listener (ssh, redis, …) is
// excluded by construction.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ownedPorts } from '../lib/ensure-url.js'

test('returns every owned port except the one already in the URL', () => {
  const running = { port: 3080, rows: [{ pid: '1', ports: [3080, 40627, 43741] }] }
  assert.deepEqual(ownedPorts(running, 3080), [40627, 43741])
})

test('never includes the excluded port even when it is owned', () => {
  const running = { port: 3080, rows: [{ pid: '1', ports: [3080] }] }
  assert.deepEqual(ownedPorts(running, 3080), [])
})

test('collects ports across several dsh rows, sorted and de-duplicated', () => {
  const running = {
    port: 3080,
    rows: [
      { pid: '1', ports: [3080, 5001] },
      { pid: '2', ports: [4000, 5001] },
    ],
  }
  assert.deepEqual(ownedPorts(running, 3080), [4000, 5001])
})

test('tolerates a missing or malformed listener table', () => {
  assert.deepEqual(ownedPorts(undefined, 3080), [])
  assert.deepEqual(ownedPorts({}, 3080), [])
  assert.deepEqual(ownedPorts({ rows: [] }, 3080), [])
  assert.deepEqual(ownedPorts({ rows: [{ ports: [0, -1] }] }, 3080), [])
})

test('a single-port server forwards nothing extra', () => {
  assert.deepEqual(ownedPorts({ port: 3080, rows: [{ pid: '1', ports: [3080] }] }, 3080), [])
})
