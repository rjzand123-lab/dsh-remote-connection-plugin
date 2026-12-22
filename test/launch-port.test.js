// A fresh remote instance must land on the fixed UI port (3080 by default), not
// on whatever the OS picks: the tunnel mirrors the remote port, so an unknown
// port makes the takeover target unpredictable. A foreign process holding 3080
// is a clear refusal, not a random fallback that later dies on EADDRINUSE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ensureUrl } from '../lib/ensure-url.js'

function ops(overrides = {}) {
  const calls = []
  const base = {
    isRunning: async () => ({ running: false, pid: '', port: 0 }),
    portOwner: async (_alias, port) => { calls.push(['owner', port]); return overrides.owner || '' },
    launchDsh: async (_alias, path, port) => {
      calls.push(['launch', path, port])
      return { logPath: '/home/u/.dsh/logs/new.log', pid: '222' }
    },
    stopPid: async () => ({ ok: true, stopped: false }),
    waitPortFree: async () => true,
    waitForUrl: async () => 'http://127.0.0.1:3080/?token=new',
  }
  const merged = { ...base, ...overrides }
  merged.calls = calls
  return merged
}

test('a fresh instance launches on the fixed UI port and is checked for owners first', async () => {
  const o = ops()
  const result = await ensureUrl('demo', '/usr/bin/dsh', { restart: false }, o)
  assert.deepEqual(o.calls, [['owner', 3080], ['launch', '/usr/bin/dsh', 3080]])
  assert.equal(result.startedPid, '222')
  assert.match(result.url, /token=new/)
})

test('a foreign process holding 3080 refuses the launch instead of picking another port', async () => {
  const o = ops({ owner: '4242' })
  await assert.rejects(
    () => ensureUrl('demo', '/usr/bin/dsh', { restart: false }, o),
    (e) => e.code === 'port-busy' && e.pid === '4242' && /3080/.test(e.message),
  )
  assert.deepEqual(o.calls, [['owner', 3080]], 'nothing is stopped or launched')
})

test('DSH_REMOTE_PORT moves the fixed port without touching the default', async () => {
  const previous = process.env.DSH_REMOTE_PORT
  process.env.DSH_REMOTE_PORT = '3099'
  try {
    const o = ops()
    await ensureUrl('demo', '/usr/bin/dsh', { restart: false }, o)
    assert.deepEqual(o.calls, [['owner', 3099], ['launch', '/usr/bin/dsh', 3099]])
  } finally {
    if (previous === undefined) delete process.env.DSH_REMOTE_PORT
    else process.env.DSH_REMOTE_PORT = previous
  }
})

console.log('launch port OK: fixed 3080, foreign owner refused, env override honoured')
