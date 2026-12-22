// Restart path regression. Two real failures shaped this file:
//  1. a deleted import made a confirmed restart stop the old server and then
//     throw "launchDsh is not defined";
//  2. the stopped pid came from `ps | head -1`, which picked a `--port 0`
//     instance while another process held the port, so the relaunch died on
//     EADDRINUSE after a 40 second wait.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ensureUrl } from '../lib/ensure-url.js'

function ops(overrides = {}) {
  const calls = []
  const base = {
    isRunning: async () => ({ running: true, pid: '111', port: 3080 }),
    waitForUrl: async () => '',
    portOwner: async (_alias, port) => { calls.push(['owner', port]); return '999' },
    waitPortFree: async () => true,
    stopPid: async (_alias, pid) => { calls.push(['stop', pid]); return { ok: true, stopped: true } },
    launchDsh: async (_alias, path, port) => {
      calls.push(['launch', path, port])
      return { logPath: '/home/u/.dsh/logs/new.log', pid: '222' }
    },
  }
  return { calls, ...base, ...overrides }
}

test('without confirmation it asks and never stops or launches', async () => {
  const o = ops()
  await assert.rejects(() => ensureUrl('demo', '/usr/bin/dsh', { restart: false }, o),
    (e) => e.code === 'token-stale' && e.pid === '111')
  assert.deepEqual(o.calls, [])
})

test('confirmed restart stops the port owner, not the first ps row, then relaunches on that port', async () => {
  const o = ops({ waitForUrl: async (_a, log) => (log === '/home/u/.dsh/logs/new.log' ? 'http://127.0.0.1:3080/?token=new' : '') })
  const result = await ensureUrl('demo', '/usr/bin/dsh', { restart: true }, o)
  assert.deepEqual(o.calls, [['owner', 3080], ['stop', '999'], ['launch', '/usr/bin/dsh', 3080]])
  assert.equal(result.startedPid, '222')
  assert.match(result.url, /token=new/)
})

test('a port that stays busy after the stop is reported instead of launching into EADDRINUSE', async () => {
  const o = ops({ waitPortFree: async () => false })
  await assert.rejects(() => ensureUrl('demo', '/usr/bin/dsh', { restart: true }, o), /端口 3080 仍被占用/)
  assert.deepEqual(o.calls.map((c) => c[0]), ['owner', 'stop'])
})

test('launch failure after stop is reported as relaunch-failed, not a ReferenceError', async () => {
  const o = ops({ launchDsh: async () => ({ logPath: '', pid: '' }) })
  await assert.rejects(() => ensureUrl('demo', '/usr/bin/dsh', { restart: true }, o),
    (e) => /旧进程已停止，但新实例启动失败/.test(e.message) && /日志路径/.test(e.message))
  assert.deepEqual(o.calls.map((c) => c[0]), ['owner', 'stop'])
})

test('stop refusal means no launch is attempted', async () => {
  const o = ops({ stopPid: async () => ({ ok: false, error: 'permission denied' }) })
  await assert.rejects(() => ensureUrl('demo', '/usr/bin/dsh', { restart: true }, o), /permission denied/)
  assert.deepEqual(o.calls.map((c) => c[0]), ['owner'])
})

test('a fatal line in the fresh log fails fast instead of waiting out the poll', async () => {
  const o = ops({
    waitForUrl: async (_a, _log, _t, _w, abort) => {
      if (abort) throw new Error('远端启动日志报告失败：EADDRINUSE')
      return ''
    },
  })
  await assert.rejects(() => ensureUrl('demo', '/usr/bin/dsh', { restart: true }, o), /EADDRINUSE/)
})
