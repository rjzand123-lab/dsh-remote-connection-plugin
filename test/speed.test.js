// The takeover's felt speed is mostly the number of ssh round trips it makes
// before the window can open, so the cheap wins are structural, not cosmetic:
//  - a warm server must not pay for locating the dsh binary (`command -v dsh`
//    costs ~2s on the tested host and is only needed to START a server);
//  - the poll for a launch token must not spend two round trips per tick.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ensureUrl } from '../lib/ensure-url.js'
import { scanLaunchLog } from '../lib/auth-url.js'

function ops(overrides = {}) {
  const calls = []
  const base = {
    isRunning: async () => ({ running: false, pid: '', port: 0 }),
    waitForUrl: async () => 'http://127.0.0.1:3080/?token=abc',
    portOwner: async () => '',
    waitPortFree: async () => true,
    stopPid: async () => ({ ok: true, stopped: true }),
    launchDsh: async (_alias, path, port) => {
      calls.push(['launch', path, port])
      return { logPath: '/root/.dsh/logs/new.log', pid: '222' }
    },
    findDsh: async () => {
      calls.push(['findDsh'])
      return '/usr/local/bin/dsh'
    },
  }
  return { calls, ...base, ...overrides }
}

test('a warm server never runs command -v dsh', async () => {
  const o = ops({
    isRunning: async () => ({ running: true, pid: '111', port: 3080 }),
    waitForUrl: async () => 'http://127.0.0.1:3080/?token=warm',
  })
  const result = await ensureUrl('demo', '', { restart: false }, o)
  assert.equal(result.url, 'http://127.0.0.1:3080/?token=warm')
  assert.deepEqual(o.calls, [], 'no launch, no binary lookup on the reuse path')
})

test('a cold start resolves the binary exactly once, and only then', async () => {
  const o = ops()
  const result = await ensureUrl('demo', '', { restart: false }, o)
  assert.equal(result.startedPid, '222')
  assert.deepEqual(o.calls.filter((c) => c[0] === 'findDsh').length, 1)
  assert.deepEqual(o.calls.filter((c) => c[0] === 'launch'), [['launch', '/usr/local/bin/dsh', 3080]])
})

test('an explicit path still wins over the lookup', async () => {
  const o = ops()
  await ensureUrl('demo', '/opt/dsh', { restart: false }, o)
  assert.equal(o.calls.some((c) => c[0] === 'findDsh'), false)
  assert.deepEqual(o.calls.filter((c) => c[0] === 'launch'), [['launch', '/opt/dsh', 3080]])
})

test('a host without dsh fails with a readable message instead of launching', async () => {
  const o = ops({ findDsh: async () => '' })
  await assert.rejects(() => ensureUrl('demo', '', { restart: false }, o), /远端没有安装 dsh/)
  assert.equal(o.calls.some((c) => c[0] === 'launch'), false)
})

test('the token poll carries the fatal check in the same round trip', async () => {
  // One command, two answers: the URL half and the failure half, separated by a
  // marker. Two `run()`s per tick was ~700ms of pure transport on the tested host.
  const seen = []
  const result = await scanLaunchLog('demo', '/root/.dsh/logs/new.log', async (_alias, cmd) => {
    seen.push(cmd)
    return { out: 'dsh web: http://127.0.0.1:3080/?token=tok\n===FATAL===\nEADDRINUSE\n' }
  })
  assert.equal(seen.length, 1, 'exactly one round trip')
  assert.deepEqual(result.urls, ['http://127.0.0.1:3080/?token=tok'])
  assert.equal(result.fatal, 'EADDRINUSE')
})