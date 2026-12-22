// Token discovery must look where a live server actually printed its URL.
//
// A real host ran `dsh web` from a terminal: its URL went to
// $HOME/.dsh/web-console.log, not to logs/remote-web-*.log. Scanning only the
// launch logs reported "token lost" for a server that was still perfectly
// reusable, and the user was then offered a destructive restart that failed.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SCAN_ALL } from '../lib/auth-url.js'

test('the default scan includes the terminal console log', () => {
  assert.match(SCAN_ALL, /web-console\.log/)
})

test('the console log is scanned first, before launch logs', () => {
  const consoleAt = SCAN_ALL.indexOf('web-console.log')
  const launchAt = SCAN_ALL.indexOf('.dsh/logs')
  assert.ok(consoleAt >= 0 && launchAt >= 0)
  assert.ok(consoleAt < launchAt, 'console log must be read before launch logs')
})

test('the scan skips missing files instead of failing the whole command', () => {
  assert.match(SCAN_ALL, /\[ -f "\$f" \] \|\| continue/)
})
