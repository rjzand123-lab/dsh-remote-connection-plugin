// The sidebar entry opens a centered modal hosted in shell.overlay: it must not
// replace the main panel, and close via the close button, the backdrop and Esc.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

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
  const cells = []; const effects = []; let cursor = 0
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
let leaveResult = { alias: 'demo', stopped: { ok: true, stopped: true }, needsRestart: true }
const fetchStub = async (_url, init) => {
  const body = JSON.parse(init.body)
  requests.push(body)
  let result
  if (body.method === 'hosts') result = { hosts: [{ alias: 'demo', host: 'h', port: 22, user: 'root' }] }
  else if (body.method === 'state') result = { state: {}, startupIssue: null }
  else if (body.method === 'leave') result = leaveResult
  else if (body.method === 'restart-shell') result = { ok: true }
  else result = {}
  return { ok: true, json: async () => ({ ok: true, result }) }
}

const keyListeners = new Set()
const documentStub = {
  addEventListener(type, fn) { if (type === 'keydown') keyListeners.add(fn) },
  removeEventListener(type, fn) { if (type === 'keydown') keyListeners.delete(fn) },
}

const kit = makeReact()
let registered
const sandbox = {
  window: { __ModuleLoader__: { load: (row) => { registered = row } } },
  document: documentStub,
  fetch: fetchStub, URL, Object, Array, String, Boolean, JSON, setTimeout, console,
}
sandbox.globalThis = sandbox
vm.createContext(sandbox)
vm.runInContext(readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8'), sandbox, { filename: 'client.js' })

const plugin = registered.factory((id) => (id === 'react' ? kit.React : null))
const slots = []
plugin.apply({ slots: { inject: (_n, fn) => fn(), register: (d, v) => slots.push({ d, v }) } })

assert.equal(slots.some((s) => s.d.name === 'main'), false, 'must not register a main pane')
const pane = slots.find((s) => s.d.name === 'shell.overlay' && s.d.id === 'remote-client').v
const entryIcon = slots.find((s) => s.d.name === 'sidebar.panellist' && s.d.id === 'remote-client').v

function render() { kit.reset(); return pane({}) }
let cleanups = []
function drain() {
  for (const cleanup of cleanups) { if (typeof cleanup === 'function') cleanup() }
  cleanups = []
  for (const effect of kit.effects.splice(0)) { const cleanup = effect(); if (typeof cleanup === 'function') cleanups.push(cleanup) }
}
function clickEntry() {
  kit.reset()
  const iconTree = entryIcon({ size: 16, active: false })
  const clickable = walk(iconTree).find((n) => n.props && typeof n.props.onClick === 'function')
  clickable.props.onClick({ stopPropagation() {}, preventDefault() {} })
}
function byRole(tree, role) { return walk(tree).find((n) => n.props && n.props.role === role) }
function closeButton(tree) { return walk(tree).find((n) => n.type === 'button' && n.props && n.props['aria-label'] === '关闭') }

assert.equal(render(), null, 'closed on first render')
drain()
clickEntry()
let tree = render(); drain()
await tick(); await tick(); tree = render()
assert.ok(byRole(tree, 'dialog'), 'entry click opens the modal')
assert.equal(byRole(tree, 'dialog').props['aria-modal'], 'true')
assert.equal(nodeText(tree).includes('接管整个桌面端'), true)
for (const label of ['连接', '断开', '复制登录链接', '打开官方远程连接']) {
  assert.equal(walk(tree).some((n) => n.type === 'button' && nodeText(n) === label), false, 'no standalone connect button: ' + label)
}

// Close button
closeButton(tree).props.onClick()
tree = render(); drain()
assert.equal(tree, null, 'close button closes the modal')

// Backdrop
clickEntry(); tree = render(); drain()
byRole(tree, 'presentation').props.onClick()
tree = render(); drain()
assert.equal(tree, null, 'backdrop click closes the modal')

// Escape
clickEntry(); tree = render(); drain()
assert.equal(keyListeners.size, 1, 'one document keydown listener while open')
for (const fn of [...keyListeners]) fn({ key: 'Escape', stopPropagation() {} })
tree = render(); drain()
assert.equal(tree, null, 'Escape closes the modal')
assert.equal(keyListeners.size, 0, 'the listener is removed when closed')

// leave() failure is surfaced and does not pretend success by restarting.
leaveResult = { alias: 'demo', stopped: { ok: false, error: 'permission denied' }, needsRestart: true }
clickEntry(); tree = render(); drain()
await tick(); await tick(); tree = render()
const leaveBtn = walk(tree).find((n) => n.type === 'button' && nodeText(n) === '退出接管')
leaveBtn.props.onClick()
await tick(); await tick(); tree = render()
const text = nodeText(tree)
assert.equal(text.includes('permission denied'), true, 'the leave failure is shown: ' + text)
assert.equal(requests.some((r) => r.method === 'restart-shell'), false, 'a failed leave must not restart the shell')
console.log('modal open/close + leave failure OK')
