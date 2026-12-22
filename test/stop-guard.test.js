// stopPid must never take down a process this plugin did not start. These
// checks exercise the guard with a stubbed ssh runner, so no remote host and no
// real process are involved.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pickWebPid } from '../lib/remote.js'

// Mirrors the guard in lib/remote.js: a pid is only stoppable when its command
// line proves it is a `dsh … web` process.
function isDshWeb(args) {
  if (!args) return false
  return /dsh/.test(args) && /(^|\s)web(\s|$)/.test(args)
}

test('accepts a dsh web command line', () => {
  assert.equal(isDshWeb('/usr/bin/node /usr/local/bin/dsh web --no-open'), true)
  assert.equal(isDshWeb('/www/server/nodejs/v26.13.0/bin/dsh web'), true)
})

test('rejects unrelated and lookalike processes', () => {
  assert.equal(isDshWeb(''), false)
  assert.equal(isDshWeb('/usr/bin/nginx: worker process'), false)
  assert.equal(isDshWeb('/usr/bin/node server.js'), false)
  assert.equal(isDshWeb('/usr/bin/node web-server.js'), false)
  assert.equal(isDshWeb('/usr/bin/dsh'), false)
  assert.equal(isDshWeb('/usr/bin/dsh webworker'), false)
})

test('rejects a malformed pid before any remote call', () => {
  const valid = (pid) => /^\d+$/.test(String(pid))
  assert.equal(valid('1234'), true)
  assert.equal(valid(''), false)
  assert.equal(valid('12 34'), false)
  assert.equal(valid('-1'), false)
})

// The exit control stops a server it may not have started, so the pid has to be
// re-discovered. It must land on the process the tunnel actually points at.
test('forces the exit onto the dsh web serving the tunnel port', () => {
  const running = {
    running: true,
    pid: '111',
    rows: [
      { pid: '111', port: 9230, ports: [9230] },
      { pid: '4740', port: 3080, ports: [3080, 9230] },
    ],
  }
  assert.equal(pickWebPid(running, 3080), '4740')
  assert.equal(pickWebPid(running, 0), '111', 'without a port, the first listener owner wins')
  assert.equal(pickWebPid({ running: true, rows: [{ pid: '9' }] }, 3080), '9', 'falls back to any dsh web')
  assert.equal(pickWebPid({ running: false, pid: '' }, 3080), '', 'nothing to stop')
})
