// A saved takeover must never prevent the local shell from booting. Every
// prepare failure becomes a reported issue and a resolved promise, never a
// thrown plugin activation error.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { installStartupTakeover } from '../lib/startup.js'

function fakeCtx() {
  const cleanups = []
  return {
    cleanups,
    effect(fn) { cleanups.push(fn()) },
    get: () => ({ getOrigin: () => 'http://127.0.0.1:9999' }),
  }
}

async function boot(prepareImpl) {
  const ctx = fakeCtx()
  let issue = 'unset'
  await installStartupTakeover(ctx, {
    alias: 'demo', saved: {}, installDir: '/dsh', tokenRef: { value: '' },
    prefix: '/remote-dsh/api', onIssue: (value) => { issue = value }, prepareImpl,
    installImpl: () => () => {},
  })
  return { issue, cleanups: ctx.cleanups }
}

test('token-stale at boot falls back local and reports the restart question', async () => {
  const error = Object.assign(new Error('token gone'), { code: 'token-stale', pid: '333', port: 3080 })
  const { issue } = await boot(async () => { throw error })
  assert.equal(issue.needsRestart, true)
  assert.equal(issue.pid, '333')
  assert.equal(issue.port, 3080)
})

test('any other boot failure also falls back local instead of rejecting activation', async () => {
  const { issue } = await boot(async () => { throw new Error('ssh: connect failed') })
  assert.equal(issue.needsRestart, false)
  assert.match(issue.message, /ssh: connect failed/)
})

test('version refusal closes the prepared tunnel and falls back local', async () => {
  let closed = 0
  const state = {
    port: 3080, startedPid: '', verdict: { state: 'remote-newer' },
    release: { version: '9.9.9' }, local: { version: '1.0.0' },
    close() { closed++ },
  }
  const { issue } = await boot(async () => state)
  assert.equal(closed, 1)
  assert.match(issue.message, /高于本地壳/)
})
