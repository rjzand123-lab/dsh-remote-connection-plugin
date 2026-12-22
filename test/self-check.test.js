// The boot self-check is the adapter's smoke detector: it does not care what the
// shell calls its seams, it asks the local Host for one revisioned bundle from the
// remote boot table and reports whether the REMOTE answered. A shell update that
// renames or reorders those seams turns this into `ok:false` instead of a window
// that quietly renders local plugins against remote data.
import assert from 'node:assert/strict'
import http from 'node:http'
import { test } from 'node:test'
import { probePathOf, selfCheck } from '../lib/takeover.js'

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)))
}

function shutdown(server) {
  return new Promise((resolve) => {
    server.closeAllConnections?.()
    server.close(() => resolve())
  })
}

test('the probe is a revisioned plugin bundle from the remote table', () => {
  const rows = [
    { kind: 'global', name: '__DSH_BOOT__', value: {} },
    { kind: 'style', text: ':root{}' },
    { kind: 'script-preload', src: 'plugins/??a/client.js,b/client.js&rev=1' },
    { kind: 'script-src', src: 'plugins/??@deepseek-ai/dsh-client-modules/client.js&rev=2' },
  ]
  assert.equal(probePathOf(rows), 'plugins/??a/client.js,b/client.js&rev=1', 'the first plugin bundle is the probe')
  assert.equal(probePathOf([{ kind: 'script-src', src: './assets/index-abc.js' }]), '', 'a local asset is never a probe')
  assert.equal(probePathOf([]), '')
  assert.equal(probePathOf(undefined), '')
})

test('a Host that answers from the remote reports ok', async () => {
  const seen = []
  const server = http.createServer((req, res) => {
    seen.push(req.url)
    res.writeHead(200, { 'content-type': 'application/javascript' })
    res.end('export default 1')
  })
  const port = await listen(server)
  const result = await selfCheck({ port, path: 'plugins/??a/client.js&rev=1' })
  assert.deepEqual(result, { ok: true, status: 200 })
  assert.deepEqual(seen, ['/plugins/??a/client.js&rev=1'], 'the probe keeps its query string intact')
  await shutdown(server)
})

test('a Host that answers locally (404) is reported as a broken seam', async () => {
  // This is exactly what a rev-mismatched local Host returns: it cannot serve
  // another build's revisioned bundle.
  const server = http.createServer((req, res) => { res.writeHead(404); res.end('not found') })
  const port = await listen(server)
  const result = await selfCheck({ port, path: 'plugins/??a/client.js&rev=9' })
  assert.equal(result.ok, false)
  assert.equal(result.status, 404)
  await shutdown(server)
})

test('a dead Host port is a reason, not a throw', async () => {
  const probe = http.createServer()
  const port = await listen(probe)
  await shutdown(probe)
  const result = await selfCheck({ port, path: 'plugins/??a/client.js&rev=1' })
  assert.equal(result.ok, false)
  assert.match(String(result.reason), /ECONNREFUSED|fetch failed/i)
})

test('no probe path means no probe', async () => {
  assert.deepEqual(await selfCheck({ port: 1, path: '' }), { ok: false, reason: 'no-probe' })
  assert.deepEqual(await selfCheck({ port: 0, path: 'plugins/x' }), { ok: false, reason: 'no-probe' })
})