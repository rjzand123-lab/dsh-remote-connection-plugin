// The takeover confirmation must end in a relaunch, not in a pane-local
// navigation: the Desktop shell reads its Host URL once at boot, so the saved
// choice only lands on the next launch. This drives the real client entry with
// the small React stand-in used by the other UI tests.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const nodeRequire = createRequire(import.meta.url)
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

function nodeText(node) {
  if (node === null || node === undefined) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(nodeText).join('')
  return nodeText(node.children)
}

function walk(node, out = []) {
  if (node === null || node === undefined) return out
  if (Array.isArray(node)) { for (const child of node) walk(child, out); return out }
  if (typeof node !== 'object') return out
  out.push(node)
  for (const child of (node.children || [])) walk(child, out)
  return out
}

function makeReact() {
  const cells = []
  const effects = []
  let cursor = 0
  function useState(initial) {
    const i = cursor++
    if (!(i in cells)) cells[i] = initial
    const set = (value) => { cells[i] = typeof value === 'function' ? value(cells[i]) : value }
    return [cells[i], set]
  }
  function useEffect(fn) { effects.push(fn) }
  function createElement(type, props) { return { type, props: props || {}, children: [].slice.call(arguments, 2) } }
  return { React: { createElement, useState, useEffect }, cells, effects, reset() { cursor = 0 } }
}

const requests = []
const fetchStub = async (_url, init) => {
  const body = JSON.parse(init.body)
  requests.push(body)
  let result
  if (body.method === 'hosts') result = { hosts: [{ alias: 'demo', host: 'h', port: 22, user: 'root' }] }
  else if (body.method === 'state') result = { state: {}, startupIssue: null }
  else if (body.method === 'takeover') result = {
    alias: 'demo', url: 'http://127.0.0.1:3080', port: 3080,
    release: { version: '0.3.0-rc.1' }, local: { version: '0.3.0-rc.1' },
    verdict: { state: 'same' }, startedPid: '',
  }
  else if (body.method === 'apply-takeover') result = { alias: 'demo', applied: true, needsRestart: true }
  else if (body.method === 'restart-shell') result = { ok: true, exe: 'E:\\dsh\\DeepSeek Harness.exe', pid: 1, stopped: true }
  else result = {}
  return { ok: true, json: async () => ({ ok: true, result }) }
}

let registered
const kit = makeReact()
const sandbox = {
  window: { __ModuleLoader__: { load: (row) => { registered = row } } },
  fetch: fetchStub, URL, Object, Array, String, Boolean, JSON, setTimeout, console,
}
sandbox.globalThis = sandbox
vm.createContext(sandbox)
vm.runInContext(readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8'), sandbox, { filename: 'client.js' })

const clientRequire = (id) => {
  if (id === 'react') return kit.React
  return nodeRequire(fileURLToPath(new URL('../lib/' + id.replace(/^\.\//, ''), import.meta.url)))
}

const plugin = registered.factory(clientRequire)
const slots = []
plugin.apply({ slots: { inject: (_n, fn) => fn(), register: (d, v) => slots.push({ d, v }) } })
const pane = slots.find((s) => s.d.name === 'shell.overlay' && s.d.id === 'remote-client').v
const entryIcon = slots.find((s) => s.d.name === 'sidebar.panellist' && s.d.id === 'remote-client').v

function render() { kit.reset(); return pane() }
function openDialog() {
  kit.reset()
  const iconTree = entryIcon({ size: 16, active: false })
  walk(iconTree).find((n) => n.props && typeof n.props.onClick === 'function').props.onClick({ stopPropagation() {}, preventDefault() {} })
}
function button(tree, label) { return walk(tree).find((n) => n.type === 'button' && nodeText(n) === label) }

let tree = render()
for (const effect of kit.effects.splice(0)) effect()
openDialog()
tree = render()
for (const effect of kit.effects.splice(0)) effect()
await tick(); await tick()
tree = render()

button(tree, '接管整个桌面端').props.onClick()
await tick(); await tick(); await tick()
tree = render()
assert.ok(button(tree, '接管并重启'), 'asks for confirmation after the probe')

button(tree, '接管并重启').props.onClick()
await tick(); await tick(); await tick()
tree = render()

const methods = requests.map((r) => r.method)
assert.ok(methods.indexOf('apply-takeover') >= 0, 'the choice is saved')
assert.ok(methods.indexOf('restart-shell') > methods.indexOf('apply-takeover'),
  'the shell is relaunched after saving, because only a boot re-reads the Host')
assert.ok(nodeText(tree).includes('已重启'), 'the pane reports the relaunch')
assert.ok(!nodeText(tree).includes('setFull'), 'no dangling pane-local state')
console.log('apply flow OK: save -> restart-shell -> boot takeover')
