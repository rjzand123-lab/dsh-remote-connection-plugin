// "退出，保留远端" must really leave the server alone — including a server this
// plugin started. The trade (warm next start vs. stale plugin code) is the user's
// call, so the switch has to be exact: no stop path may run behind it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// exitTakeover forgets the saved state; keep that out of the real ~/.dsh.
process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'dshrc-home-'))

const { exitTakeover, remember } = await import('../lib/takeover.js')
const { renderExitScript } = await import('../lib/exit-overlay.js')

function stateWith(spy) {
  return { alias: 'demo', port: 3080, close() {}, stopRemote: async (opts) => { spy.push(opts); return { ok: true, stopped: true } } }
}

test('keep leaves a server this plugin started running', async () => {
  const calls = []
  remember(stateWith(calls))
  const result = await exitTakeover('demo', { keep: true })
  assert.deepEqual(calls, [], 'stopRemote must not be called at all')
  assert.equal(result.stopped.reason, 'kept')
  assert.equal(result.stopped.stopped, false)
})

test('without keep the stop path is unchanged', async () => {
  const calls = []
  remember(stateWith(calls))
  const result = await exitTakeover('demo', { forceStop: true })
  assert.deepEqual(calls, [{ force: true }])
  assert.equal(result.stopped.stopped, true)
})

test('the in-window control offers both exits and sends the right flag', () => {
  const script = renderExitScript({ api: '/remote-dsh/api' })
  assert.ok(script.includes('退出并停止远端'), 'the destructive choice stays available')
  assert.ok(script.includes('退出，保留远端'), 'the warm-start choice exists')
  assert.ok(script.includes("send(method, params)") && script.includes("{ keep: true }"), 'keep travels as a parameter')
  assert.ok(script.includes("{ forceStop: true }"), 'stop still travels as forceStop')
  // Same-origin relative API only: a cross-origin POST would fail its preflight.
  assert.ok(!/http:\/\/127\.0\.0\.1/.test(script))
})