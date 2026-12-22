// Pins the pane's visible surface: the standalone connect/start flow (连接、断开、
// 复制登录链接、打开官方远程连接) has been removed from the UI because it
// conflicted with the takeover entry. Opening the dialog must render only the
// takeover actions and must never fire probe/start on its own. No browser, ssh,
// or network.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const nodeRequire = createRequire(import.meta.url)
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

const START_URL = 'http://127.0.0.1:3080/?token=abc123'
const ENTRY_URL = 'http://127.0.0.1:3080/?token=abc123'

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
const copied = []
const fetchStub = async (_url, init) => {
  const body = JSON.parse(init.body)
  requests.push(body)
  let result
  if (body.method === 'hosts') result = { hosts: [{ alias: 'demo', host: 'h', port: 22, user: 'root' }] }
  else if (body.method === 'state') result = { state: {}, startupIssue: null }
  else if (body.method === 'probe') result = { alias: 'demo', dshPath: '/usr/bin/dsh', missing: false, running: true, pid: '9' }
  else if (body.method === 'start') result = { alias: 'demo', url: START_URL, remotePort: 3080, started: false }
  else if (body.method === 'login-info') result = { link: START_URL, entry: ENTRY_URL, connected: true }
  else result = { ok: true }
  return { ok: true, json: async () => ({ ok: true, result }) }
}

const kit = makeReact()
let registered
const sandbox = {
  window: { __ModuleLoader__: { load: (row) => { registered = row } } },
  fetch: fetchStub, URL, Object, Array, String, Boolean, JSON, setTimeout, console,
  navigator: { clipboard: { writeText: async (text) => { copied.push(text) } } },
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
function frameOf(tree) {
  // The pane renders the tunnel URL in a shell-native webview guest. This
  // harness never executes component functions, so the element sits in the
  // tree as { type: RemoteGuest, props: { src, workspace } } — match it by
  // its props.src instead of by tag name.
  return walk(tree).find((n) => (n.props && typeof n.props.src === 'string')) ||
    walk(tree).find((n) => n.type === 'webview');
}

let tree = render()
for (const effect of kit.effects.splice(0)) effect()
openDialog()
tree = render()
for (const effect of kit.effects.splice(0)) effect()
await tick(); await tick()
tree = render()

// The standalone connect/start flow is hidden: the dialog must expose only the
// takeover actions, never a 连接 / 断开 / login-link button, and must not fire a
// start/probe request just by opening.
for (const label of ['连接', '断开', '复制登录链接', '打开官方远程连接', '返回主页']) {
  assert.equal(button(tree, label), undefined, 'connect/start button must not render: ' + label)
}
assert.ok(button(tree, '接管整个桌面端'), 'takeover entry stays')
assert.ok(button(tree, '退出接管'), 'leave action stays')
assert.ok(button(tree, '退出（保留远端）'), 'keep-remote action stays')
assert.equal(frameOf(tree), undefined, 'no inline remote preview without the connect flow')
assert.equal(requests.some((r) => r.method === 'start' || r.method === 'probe'), false,
  'opening the dialog must not start or probe a remote server')
console.log('no visible connect controls OK: only takeover actions are rendered')
