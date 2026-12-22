// The Host sends its one-shot `ready` IPC message with
// connection.authenticatedUrl() right after `await application`. Cordis awaits
// an async plugin `apply`, but a ctx.effect(async …) is only started, never
// awaited, so a takeover prepared in an effect always lands after the shell has
// already received the local URL. That is why a manual desktop restart still
// showed the local window.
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

const state = (over = {}) => ({
  alias: 'demo', base: 'http://127.0.0.1:3080', port: 3080, startedPid: '',
  release: { version: '1.0.0' }, local: { version: '1.0.0' }, verdict: { state: 'same' },
  injections: [], close() { this.closed = true }, ...over,
})

test('the takeover is installed before the returned promise resolves', async () => {
  const ctx = fakeCtx()
  let installed = false
  const pending = installStartupTakeover(ctx, {
    alias: 'demo', saved: {}, installDir: '/dsh', tokenRef: { value: '' },
    prefix: '/remote-dsh/api', onIssue: () => {},
    prepareImpl: async () => state(),
    installImpl: () => { installed = true; return () => {} },
  })
  // Not yet resolved: the Host must await this before asking for the URL.
  assert.equal(typeof pending.then, 'function')
  await pending
  assert.equal(installed, true, 'takeover must be installed by the time apply resolves')
})

test('cleanup is registered as an effect, not returned as an effect body', async () => {
  const ctx = fakeCtx()
  await installStartupTakeover(ctx, {
    alias: 'demo', saved: {}, installDir: '/dsh', tokenRef: { value: '' },
    prefix: '/remote-dsh/api', onIssue: () => {},
    prepareImpl: async () => state(),
    installImpl: () => () => {},
  })
  assert.equal(ctx.cleanups.length, 1)
  assert.equal(typeof ctx.cleanups[0], 'function')
})

test('a boot failure still resolves so the shell starts local', async () => {
  const ctx = fakeCtx()
  let issue
  await installStartupTakeover(ctx, {
    alias: 'demo', saved: {}, installDir: '/dsh', tokenRef: { value: '' },
    prefix: '/remote-dsh/api', onIssue: (value) => { issue = value },
    prepareImpl: async () => { throw new Error('ssh down') },
    installImpl: () => () => {},
  })
  assert.equal(issue.needsRestart, false)
  assert.match(issue.message, /ssh down/)
})

test('a hung prepare falls back local instead of blocking boot forever', async () => {
  const ctx = fakeCtx()
  let issue
  await installStartupTakeover(ctx, {
    alias: 'demo', saved: {}, installDir: '/dsh', tokenRef: { value: '' },
    prefix: '/remote-dsh/api', onIssue: (value) => { issue = value },
    timeoutMs: 30,
    prepareImpl: () => new Promise(() => {}),
    installImpl: () => () => {},
  })
  assert.equal(issue.needsRestart, false)
  assert.match(issue.message, /超时/)
})

// A cold remote can finish a second after the limit. That late state still owns
// an open ssh tunnel, so the timeout path has to close it instead of leaving a
// background ssh holding the port until the next boot trips over it.
test('a state that arrives after the timeout is closed, not leaked', async () => {
  const ctx = fakeCtx()
  let late
  let issue
  const slow = new Promise((resolve) => {
    late = resolve
    setTimeout(() => resolve(state()), 60)
  })
  await installStartupTakeover(ctx, {
    alias: 'demo', saved: {}, installDir: '/dsh', tokenRef: { value: '' },
    prefix: '/remote-dsh/api', onIssue: (value) => { issue = value },
    timeoutMs: 20,
    prepareImpl: () => slow,
    installImpl: () => () => {},
  })
  assert.match(issue.message, /超时/)
  const arrived = state()
  late(arrived)
  await new Promise((r) => setTimeout(r, 30))
  assert.equal(arrived.closed, true, 'the abandoned takeover released its tunnel')
})
