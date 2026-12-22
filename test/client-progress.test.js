// The pane must actually SHOW the recorded stages, not just fetch them: the whole
// point of the progress block is that a slow takeover explains itself.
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

const PROGRESS = {
  label: '接管 demo', elapsedMs: 30600, running: false,
  stages: [
    { name: '查找远端 dsh', detail: '', ms: 1946 },
    { name: '等待 token（远端正在加载插件）', detail: '', ms: 26100 },
    { name: '建立 SSH 隧道', detail: '', ms: 300 },
  ],
  lines: ['等待 token：第 3 次查询，已等 12s'],
}

const kit = makeReact()
let registered
const sandbox = {
  window: { __ModuleLoader__: { load: (row) => { registered = row } } },
  fetch: async (_url, init) => {
    const body = JSON.parse(init.body)
    const result = body.method === 'hosts' ? { hosts: [{ alias: 'demo', host: 'h', port: 22, user: 'root' }] }
      : body.method === 'progress' ? { progress: PROGRESS }
        : body.method === 'takeover' ? { needsRestart: true, port: 3000, pid: 42 }
          : { state: {}, startupIssue: null }
    return { ok: true, json: async () => ({ ok: true, result }) }
  },
  URL, Object, Array, String, Boolean, JSON, setTimeout, console,
}
sandbox.globalThis = sandbox
vm.createContext(sandbox)
vm.runInContext(readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8'), sandbox, { filename: 'client.js' })

const plugin = registered.factory((id) => (id === 'react' ? kit.React : nodeRequire(fileURLToPath(new URL('../lib/' + id.replace(/^\.\//, ''), import.meta.url)))))
const slots = []
plugin.apply({ slots: { inject: (_n, fn) => fn(), register: (d, v) => slots.push({ d, v }) } })
const pane = slots.find((s) => s.d.name === 'shell.overlay' && s.d.id === 'remote-client').v
const entryIcon = slots.find((s) => s.d.name === 'sidebar.panellist' && s.d.id === 'remote-client').v

kit.reset()
delete pane()
for (const effect of kit.effects.splice(0)) effect()
kit.reset()
const iconTree = entryIcon({ size: 16, active: false })
function walk(node, out = []) {
  if (node === null || node === undefined) return out
  if (Array.isArray(node)) { for (const c of node) walk(c, out); return out }
  if (typeof node !== 'object') return out
  out.push(node)
  for (const c of (node.children || [])) walk(c, out)
  return out
}
walk(iconTree).find((n) => n.props && typeof n.props.onClick === 'function').props.onClick({ stopPropagation() {}, preventDefault() {} })
kit.reset()
const tree = pane()
for (const effect of kit.effects.splice(0)) effect()
await tick()
// The progress block only belongs to an in-flight takeover: start one first.
kit.reset()
const takeoverBtn = walk(pane()).find((n) => n.type === 'button' && nodeText(n) === '接管整个桌面端')
assert.ok(takeoverBtn, 'the takeover button is present')
takeoverBtn.props.onClick({ stopPropagation() {}, preventDefault() {} })
await new Promise((resolve) => setTimeout(resolve, 20))
kit.reset()
pane()
for (const effect of kit.effects.splice(0)) effect()
await tick(); await tick(); await tick()
kit.reset()
const text = nodeText(pane())
assert.ok(text.includes('接管完成'), 'the block says whether the run is done: ' + text)
assert.ok(text.includes('31s'), 'the total is shown in seconds (30.6s → 31s)')
assert.ok(text.includes('等待 token'), 'each stage is listed by name')
assert.ok(text.includes('最慢：等待 token'), 'the slowest stage is called out')
assert.ok(text.includes('26s'), 'per-stage durations are real numbers')
// Cancelling the takeover must remove the block, not leave it ticking in place.
kit.reset()
const cancelBtn = walk(pane()).find((n) => n.type === 'button' && nodeText(n) === '取消')
assert.ok(cancelBtn, 'the confirm dialog has a cancel button')
cancelBtn.props.onClick({ stopPropagation() {}, preventDefault() {} })
kit.reset()
const afterCancel = nodeText(pane())
assert.ok(!afterCancel.includes('接管进行中') && !afterCancel.includes('接管完成') && !afterCancel.includes('最慢：'), 'cancelling hides the progress block: ' + afterCancel)
console.log('pane progress block OK: stages + total + slowest')