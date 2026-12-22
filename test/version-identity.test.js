// Version identity must never block a takeover that is otherwise working.
//
// The desktop Host reports DSH_INSTALL_DIR inside app.asar. Electron's patched
// fs reads it, a plain Node does not, so localRelease can legitimately return
// undefined. Throwing there aborted an authenticated, tunnelled takeover.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { localRelease, versionVerdict, releaseOf, rowsFromIndexHtml } from '../lib/index-html.js'

test('an unreadable install dir yields no version instead of throwing', () => {
  assert.equal(localRelease('/definitely/not/a/real/path'), undefined)
})

test('the version verdict reports unknown rather than failing', () => {
  assert.deepEqual(versionVerdict(undefined, { version: '0.2.2-rc.5' }), { state: 'unknown' })
  assert.deepEqual(versionVerdict({ version: '1.0.0' }, undefined), { state: 'unknown' })
})

test('release identity is read from the remote boot global', () => {
  const html = '<script>globalThis["__DSH_BOOT__"] = {"rev":"x","release":{"version":"0.2.2-rc.5","commit":"3f85d88"}};</script>'
  const rows = rowsFromIndexHtml(html)
  assert.deepEqual(releaseOf(rows), { version: '0.2.2-rc.5', commit: '3f85d88' })
})

test('a matching version is reported as same', () => {
  assert.equal(versionVerdict({ version: '0.2.2-rc.5' }, { version: '0.2.2-rc.5' }).state, 'same')
})
