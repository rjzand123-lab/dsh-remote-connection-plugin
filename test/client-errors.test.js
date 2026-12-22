// Regression: a saved takeover that could not be restored at boot used to crash
// the pane with "setProbe is not defined"; runtime/browser errors must also be
// shown in Chinese instead of raw English.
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
  function useState(initial) { const i = cursor++; if (!(i in cells)) cells[i] = initial; const set = (v) => { cells[i] = typeof v === 'function' ? v(cells[i]) : v }; return [cells[i], set] }
  function useEffect(fn) { effects.push(fn) }
  function createElement(type, props) { return { type, props: props || {}, children: [].slice.call(arguments, 2) } }
  return { React: { createElement, useState, useEffect }, cells, effects, reset() { cursor = 0 } }
}

function boot(fetchStub) {
  const kit = makeReact()
  let registered
  const sandbox = { window: { __ModuleLoader__: { load: (row) => { registered = row } } }, fetch: fetchStub, URL, Object, Array, String, Boolean, JSON, setTimeout, console }
  sandbox.globalThis = sandbox
  vm.createContext(sandbox)
  vm.runInContext(readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8'), sandbox, { filename: 'client.js' })
  const plugin = registered.factory((id) => (id === 'react' ? kit.React : null))
  const slots = []
  plugin.apply({ slots: { inject: (_n, fn) => fn(), register: (d, v) => slots.push({ d, v }) } })
  const pane = slots.find((s) => s.d.name === 'shell.overlay' && s.d.id === 'remote-client').v
  const entryIcon = slots.find((s) => s.d.name === 'sidebar.panellist' && s.d.id === 'remote-client').v
  const render = () => { kit.reset(); return pane({}) }
  const open = () => {
    kit.reset()
    const tree = entryIcon({ size: 16, active: false })
    walk(tree).find((n) => n.props && typeof n.props.onClick === 'function').props.onClick({ stopPropagation() {}, preventDefault() {} })
  }
  return { render, open, kit }
}

// 1. startupIssue path: setProbe must exist and the confirm dialog must show.
{
  const { render, open, kit } = boot(async (_url, init) => {
    const body = JSON.parse(init.body)
    let result
    if (body.method === 'hosts') result = { hosts: [{ alias: 'demo', host: 'h', port: 22, user: 'root' }] }
    else if (body.method === 'state') result = { state: {}, startupIssue: { alias: 'demo', pid: '647053', port: 3080, needsRestart: true, message: 'token stale' }, logPath: '' }
    else result = {}
    return { ok: true, json: async () => ({ ok: true, result }) }
  })
  let tree = render()
  for (const e of kit.effects.splice(0)) e()
  open()
  tree = render()
  for (const e of kit.effects.splice(0)) e()
  await tick(); await tick()
  tree = render()
  const text = nodeText(tree)
  assert.equal(text.includes('is not defined'), false, 'no raw ReferenceError: ' + text)
  assert.ok(text.includes('647053'), 'the confirm dialog shows the running pid: ' + text)
  assert.ok(text.includes('停止并重启远端'), 'offers the explicit restart action')
}

// 2. Browser-level and ssh-level English errors are rendered in Chinese.
{
  const { render, open, kit } = boot(async (_url, init) => {
    const body = JSON.parse(init.body)
    if (body.method === 'hosts') return { ok: true, json: async () => ({ ok: false, error: 'Failed to fetch' }) }
    return { ok: true, json: async () => ({ ok: true, result: {} }) }
  })
  render()
  for (const e of kit.effects.splice(0)) e()
  open()
  const tree = render()
  for (const e of kit.effects.splice(0)) e()
  await tick(); await tick()
  const text = nodeText(render())
  assert.ok(text.includes('无法连接本地服务'), 'Failed to fetch is translated: ' + text)
  assert.equal(text.includes('Failed to fetch'), false)
}
console.log('startup issue + Chinese error messages OK')
