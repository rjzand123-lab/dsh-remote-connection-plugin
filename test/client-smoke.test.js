// Exercises the browser entry with a tiny stateful React stand-in. It drives
// the stale-token path: first probe asks, only an explicit click on
// "停止并重启远端" may send restart:true. No browser or SSH involved.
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
  function createElement(type, props) {
    return { type, props: props || {}, children: [].slice.call(arguments, 2) }
  }
  return { React: { createElement, useState, useEffect }, cells, effects, reset() { cursor = 0 } }
}

const requests = []
const fetchStub = async (_url, init) => {
  const body = JSON.parse(init.body)
  requests.push(body)
  let result
  if (body.method === 'hosts') result = { hosts: [{ alias: 'demo', host: 'h', port: 22, user: 'root' }] }
  else if (body.method === 'state') result = { state: {}, startupIssue: null }
  else if (body.method === 'takeover' && body.params.restart !== true) result = { needsRestart: true, pid: '647053', message: 'stale token' }
  else result = { alias: 'demo', release: { version: '1.0.0' }, local: { version: '1.0.0' }, verdict: { state: 'same' }, startedPid: '9', port: 3080 }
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

// The client factory `require`s sibling modules by path. The real loader resolves
// them; this stub dispatches on the specifier so those modules stay real code.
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
  const clickable = walk(iconTree).find((n) => n.props && typeof n.props.onClick === 'function')
  clickable.props.onClick({ stopPropagation() {}, preventDefault() {} })
}
function button(tree, label) {
  return walk(tree).find((n) => n.type === 'button' && nodeText(n) === label)
}

let tree = render()
assert.equal(tree, null, 'dialog stays closed until the sidebar entry is clicked')
for (const effect of kit.effects.splice(0)) effect()
openDialog()
tree = render()
for (const effect of kit.effects.splice(0)) effect()
await tick(); await tick()
tree = render()
assert.equal(nodeText(tree).includes('DSH 远程连接'), true, 'the centered dialog renders its title')
assert.equal(nodeText(tree).includes('demo'), true, 'hosts loaded into the select')

button(tree, '接管整个桌面端').props.onClick()
await tick(); await tick()
tree = render()
const text = nodeText(tree)
assert.equal(text.includes('已有一个 dsh web 在运行（pid 647053）'), true, 'asks before stopping')
assert.ok(button(tree, '停止并重启远端'), 'shows the explicit restart action')
assert.equal(requests.filter((r) => r.method === 'takeover' && r.params.restart === true).length, 0,
  'probing must not restart anything')

button(tree, '取消').props.onClick()
tree = render()
assert.equal(nodeText(tree).includes('停止并重启远端'), false, 'cancel dismisses the question')

button(tree, '接管整个桌面端').props.onClick()
await tick(); await tick()
tree = render()
button(tree, '停止并重启远端').props.onClick()
await tick(); await tick()
assert.equal(requests.filter((r) => r.method === 'takeover' && r.params.restart === true).length, 1,
  'only the confirmed click restarts')
tree = render()
assert.ok(button(tree, '接管并重启'), 'proceeds to the takeover confirmation after restart')
console.log('client stale-token flow OK: ask -> cancel -> ask -> confirmed restart')
