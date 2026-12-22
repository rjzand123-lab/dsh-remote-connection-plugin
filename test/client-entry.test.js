// The browser module table only contains platform seed modules and registered
// package factories. `require('./sibling.js')` is NOT resolved relative to the
// plugin: it throws "missed the module table" during activation and the ENTIRE
// panel disappears — no sidebar entry, no error in the UI, just one console line.
//
// This actually happened when client.js was split into restart-action.js and
// dialog-copy.js to satisfy the 200-line budget. Splitting a browser entry means
// a build step; until this plugin has one, helpers must live in the same factory.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')

test('client entry never requires a relative sibling module', () => {
  const relative = [...source.matchAll(/require\(\s*['"]\.{1,2}\/[^'"]+['"]\s*\)/g)].map((m) => m[0])
  assert.deepEqual(relative, [], 'relative requires break browser activation: ' + relative.join(', '))
})

test('client entry only requires platform-provided modules', () => {
  const ids = [...source.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1])
  for (const id of ids) {
    assert.equal(id.startsWith('.'), false, id + ' is not a platform module')
  }
  assert.ok(ids.includes('react'), 'react must be required')
})

test('the panel registers a sidebar entry and a shell overlay dialog, not a main view', () => {
  assert.match(source, /sidebar\.panellist/)
  assert.match(source, /id: 'remote-client'/)
  assert.match(source, /name: 'shell\.overlay'/)
  assert.doesNotMatch(source, /name: 'main', key: 'remote-client'/, 'clicking the entry must not replace the main page')
  assert.match(source, /接管整个桌面端/)
  assert.match(source, /restart-shell/)
  assert.match(source, /Escape/, 'Escape closes the dialog')
})

test('remote guest uses the shell webview lease and degrades gracefully', () => {
  assert.match(source, /dshDesktop.browser/, 'must acquire the shell browser lease')
  assert.match(source, /h\('webview'/, 'renders a webview, not a plain iframe')
  assert.match(source, /about:blank#/, 'attaches at about:blank#<lease>')
  assert.match(source, /在系统浏览器打开/, 'offers open-in-browser when no bridge')
  assert.doesNotMatch(source, /h\('iframe'/, 'no iframe: the remote forbids framing')
})
