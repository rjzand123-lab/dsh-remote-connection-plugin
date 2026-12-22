// The takeover's whole-plane proxy: the local Host must answer every renderer
// request (`/api` data AND the revisioned `plugins/…` bundles the remote boot
// table references) from the remote tunnel while still holding the remote cookie
// (the shell's own desktop cookie is local-only). Covers the HTTP path end to
// end, the WebSocket upgrade replay, and the 502 when the tunnel is gone.
import assert from 'node:assert/strict'
import http from 'node:http'
import net from 'node:net'
import { test } from 'node:test'
import { proxyPath, proxyRequest, proxyUpgrade, remoteAnswer, rendererRequest } from '../lib/proxy.js'

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)))
}

function shutdown(server) {
  return new Promise((resolve) => {
    server.closeAllConnections?.()
    server.close(() => resolve())
  })
}

test('every host path is mirrored except the takeover control API', () => {
  assert.equal(proxyPath('/api'), true)
  assert.equal(proxyPath('/api/sessions.list?x=1'), true)
  // The remote boot table references its own revisioned bundles; they must be
  // answered by the remote Host or the window boots into 404s.
  assert.equal(proxyPath('/plugins/??@deepseek-ai/dsh-client-ui-chat/client.js&rev=0647ae043524'), true)
  assert.equal(proxyPath('/remote-dsh/api'), false)
  assert.equal(proxyPath('/remote-dsh/api/takeover'), false)
  assert.equal(proxyPath('/remote-dsh'), false)
  assert.equal(proxyPath(undefined), false)
})

test('the shell main process is not mistaken for the renderer', () => {
  const renderer = { headers: { 'sec-ch-ua': '"Chromium";v="140"', 'user-agent': 'Mozilla/5.0 Chrome/140.0.0.0 Electron/44.11.5' } }
  assert.equal(rendererRequest(renderer), true)
  assert.equal(rendererRequest({ headers: { referer: 'dsh-app://app/' } }), true)
  assert.equal(rendererRequest({ headers: { 'user-agent': 'Mozilla/5.0 Chrome/140.0.0.0 Electron/44.11.5' } }), true)
  // Chromium always sends `sec-fetch-dest` (empty for fetch/XHR), undici never
  // does — so it identifies a renderer that sent no client hint and no UA.
  assert.equal(rendererRequest({ headers: { 'sec-fetch-dest': 'image' } }), true)
  assert.equal(rendererRequest({ headers: { 'sec-fetch-dest': '' } }), true)
  // Node's fetch (behind "desktop welcome") sends `sec-fetch-mode: cors` too, so
  // request metadata cannot decide on its own. Only Chromium markers can.
  assert.equal(rendererRequest({ headers: { 'sec-fetch-mode': 'cors', 'user-agent': 'node' } }), false)
  assert.equal(rendererRequest({ headers: { accept: '*/*', 'user-agent': 'node' } }), false)
  assert.equal(rendererRequest({ headers: {} }), false)
})

test('a renderer request is answered by the remote even without the desktop cookie', () => {
  // Chromium omits cookies on `crossorigin` subresources. Those used to fall
  // through to the LOCAL Host, which answered a remote-only feature from the
  // local profile (or 404) — the "this works in a browser but not in the
  // desktop" case. The proxy substitutes the remote cookie anyway.
  assert.equal(remoteAnswer({ url: '/wallpaper-engine/scene-frame/tok', headers: { 'sec-fetch-dest': 'image' } }), true)
  assert.equal(remoteAnswer({ url: '/api/x', headers: { 'sec-fetch-dest': '' } }), true)
  // The takeover's own control plane stays local.
  assert.equal(remoteAnswer({ url: '/remote-dsh/api', headers: { 'sec-fetch-dest': '' } }), false)
  // The shell main process stays local.
  assert.equal(remoteAnswer({ url: '/api/productAnalytics/enabled', headers: { 'user-agent': 'node' } }), false)
})

test('HTTP data requests reach the remote with its cookie and rewritten authority', async () => {
  const remote = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json', 'set-cookie': 'remote=leak' })
    res.end(JSON.stringify({
      url: req.url,
      method: req.method,
      cookie: req.headers.cookie,
      host: req.headers.host,
      origin: req.headers.origin,
      body: null,
    }))
  })
  const remotePort = await listen(remote)

  const local = http.createServer((req, res) => proxyRequest(req, res, { port: remotePort, cookie: 'dsh-remote=ok' }))
  const localPort = await listen(local)

  const response = await fetch(`http://127.0.0.1:${localPort}/api/sessions.list?x=1`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: 'dsh-desktop-session=local' },
    body: '{"q":1}',
  })
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('set-cookie'), null, 'remote cookies stay out of the local jar')
  const body = await response.json()
  assert.equal(body.url, '/api/sessions.list?x=1')
  assert.equal(body.method, 'POST')
  assert.equal(body.cookie, 'dsh-remote=ok', 'the remote cookie replaces the local desktop one')
  assert.equal(body.host, '127.0.0.1:' + remotePort)
  assert.equal(body.origin, 'http://127.0.0.1:' + remotePort)

  await shutdown(remote)
  await shutdown(local)
})

test('a dead tunnel answers 502 instead of hanging the renderer', async () => {
  const probe = http.createServer()
  const deadPort = await listen(probe)
  await new Promise((resolve) => probe.close(resolve))

  const local = http.createServer((req, res) => proxyRequest(req, res, { port: deadPort, cookie: 'x=y' }))
  const localPort = await listen(local)
  const response = await fetch(`http://127.0.0.1:${localPort}/api/sessions.list`)
  assert.equal(response.status, 502)
  assert.match(await response.text(), /unreachable/)
  await shutdown(local)
})

test('the WebSocket upgrade is replayed to the remote with its cookie', async () => {
  let seen = ''
  let release
  const seenHeaders = new Promise((resolve) => { release = resolve })
  const upstream = net.createServer((socket) => {
    socket.on('data', (chunk) => {
      seen += chunk.toString('latin1')
      if (!seen.includes('\r\n\r\n')) return
      if (seen.includes('HTTP/1.1 101')) return
      release(seen)
      socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n')
    })
  })
  const remotePort = await listen(upstream)

  const local = http.createServer()
  local.on('upgrade', (req, socket, head) => proxyUpgrade(req, socket, head, { port: remotePort, cookie: 'dsh-remote=ok' }))
  const localPort = await listen(local)

  const client = net.connect(localPort, '127.0.0.1')
  await new Promise((resolve) => client.once('connect', resolve))
  const head = new Promise((resolve) => {
    let buffer = ''
    client.on('data', (chunk) => {
      buffer += chunk.toString('latin1')
      if (buffer.includes('\r\n\r\n')) resolve(buffer)
    })
  })
  client.write(
    'GET /api/stream HTTP/1.1\r\nHost: 127.0.0.1:' + localPort + '\r\n' +
    'Upgrade: websocket\r\nConnection: Upgrade\r\n' +
    'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n' +
    'Cookie: dsh-desktop-session=local\r\n\r\n',
  )
  assert.match(await head, /101 Switching Protocols/)
  const forwarded = await seenHeaders
  assert.match(forwarded, /GET \/api\/stream HTTP\/1\.1/)
  assert.match(forwarded, /\r\ncookie: dsh-remote=ok/i, 'the upgrade carries the remote cookie, not the desktop one')
  assert.match(forwarded, /\r\nhost: 127\.0\.0\.1:/i, 'authority is rewritten to the tunnel')

  client.destroy()
  await shutdown(local)
  await shutdown(upstream)
})
