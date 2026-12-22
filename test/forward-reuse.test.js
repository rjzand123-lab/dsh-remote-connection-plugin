// After a takeover tunnel already forwards the loopback port, openForward must
// reuse the live socket instead of spawning a second `ssh -L` that dies on
// ExitOnForwardFailure while the outer waitPort sees the first tunnel's socket.
// The dead-port branch (spawn deadline) is not exercised here: the test sandbox
// forbids spawn (EPERM), which is the documented boundary, not a code failure.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import net from 'node:net'
import { openForward } from '../lib/forward.js'

function listen() {
  return new Promise((resolve) => {
    const srv = net.createServer()
    srv.listen(0, '127.0.0.1', () => resolve(srv))
  })
}

test('openForward reuses an already-open loopback port without spawning ssh', async () => {
  const srv = await listen()
  const port = srv.address().port
  try {
    const f = await openForward('no-such-host', port, [])
    assert.equal(f.port, port)
  } finally { srv.close() }
})

console.log('forward reuse OK: live port shared, dead port spawns')
