import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rowsFromIndexHtml, releaseOf, compareVersions, versionVerdict } from '../lib/index-html.js'
import { html } from './fixture-index.js'

const rows = rowsFromIndexHtml(html)

test('keeps boot globals and drops the remote Web entry', () => {
  const names = rows.filter((r) => r.kind === 'global').map((r) => r.name)
  assert.deepEqual(names, [
    '__DSH_CONTACT_CONFIG__',
    '__DSH_SHORTCUTS_CONFIG__',
    '__DSH_BOOT__',
    '__DSH_REMOTE_ACCESS__',
  ])
  const srcs = rows.filter((r) => r.kind === 'script-src').map((r) => r.src)
  assert.deepEqual(srcs, ['plugins/??@deepseek-ai/dsh-client-modules/client.js&rev=abc'])
})

test('never forwards the readiness settle script', () => {
  const texts = rows.filter((r) => r.kind === 'script').map((r) => r.text)
  assert.equal(texts.some((t) => t.includes('__DSH_BOOT_READY__')), false)
})

test('keeps the module queue and the theme tail, decodes preload entities', () => {
  const texts = rows.filter((r) => r.kind === 'script').map((r) => r.text)
  assert.equal(texts.some((t) => t.includes('__ModuleLoader__')), true)
  const body = rows.filter((r) => r.kind === 'script' && r.placement === 'body')
  assert.equal(body.length, 1)
  const preload = rows.find((r) => r.kind === 'script-preload')
  assert.equal(preload.src, 'plugins/??@deepseek-ai/dsh-api-gateway/client.js&rev=abc')
})

test('keeps the head style and ignores local assets and manifest links', () => {
  assert.equal(rows.filter((r) => r.kind === 'style').length, 1)
  const srcs = rows.map((r) => r.src).filter(Boolean)
  assert.equal(srcs.some((s) => s.includes('vendor-') || s.includes('index-Ciz7')), false)
})

test('reads the remote release identity', () => {
  assert.deepEqual(releaseOf(rows), { version: '0.2.2-rc.5', commit: '3f85d88' })
})

test('compares versions with prerelease ordering', () => {
  assert.equal(compareVersions('0.2.2-rc.5', '0.2.2-rc.5'), 0)
  assert.equal(compareVersions('0.2.2', '0.2.2-rc.5'), 1)
  assert.equal(compareVersions('0.2.1', '0.2.2-rc.5'), -1)
  assert.equal(compareVersions('0.2.2-rc.10', '0.2.2-rc.9'), 1)
})

test('reports which side should update', () => {
  assert.equal(versionVerdict({ version: '0.2.2-rc.5' }, { version: '0.2.2-rc.5' }).state, 'same')
  assert.equal(versionVerdict({ version: '0.2.2-rc.5' }, { version: '0.3.0' }).state, 'remote-newer')
  assert.equal(versionVerdict({ version: '0.3.0' }, { version: '0.2.2-rc.5' }).state, 'remote-older')
  assert.equal(versionVerdict(undefined, { version: '1.0.0' }).state, 'unknown')
})

// The desktop renderer applies rows in order and awaits each `script-src`. The
// module-loader bundle reads globalThis.__DSH_BOOT__ as it executes, so a boot
// global that lands after its bundle makes that load throw and the window stops
// half-rendered. In the remote document the <script src> tag really does precede
// the inline assignment, so document order alone is wrong here.
test('boot globals are applied before any bundle is loaded', () => {
  const bootAt = rows.findIndex((r) => r.kind === 'global' && r.name === '__DSH_BOOT__')
  const firstSrcAt = rows.findIndex((r) => r.kind === 'script-src')
  assert.ok(bootAt >= 0, '__DSH_BOOT__ must survive')
  assert.ok(firstSrcAt >= 0, 'the module loader bundle must survive')
  assert.ok(bootAt < firstSrcAt, '__DSH_BOOT__ must be assigned before the bundle loads')
})

test('every global precedes every script-src', () => {
  const lastGlobal = rows.map((r) => r.kind).lastIndexOf('global')
  const firstSrc = rows.map((r) => r.kind).indexOf('script-src')
  assert.ok(lastGlobal < firstSrc, 'no global may follow a script-src row')
})
