// The absolute-URL shim. A remote plugin that builds `http://127.0.0.1:<port>/…`
// makes the window dial the SSH tunnel directly: no remote cookie (the proxy
// strips the remote `set-cookie`), no Host in the path, so the request 401s or
// 404s and never appears in the plugin log. These cases pin the two rewrites
// that put such a URL back on the Host's road, plus the ports that must NOT be
// touched.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderShimScript, rewriteHttpUrl, rewriteWsUrl } from '../lib/loopback-shim.js'

const BASE = 3080
const LOCAL = 51423

test('an absolute URL on the tunnel port becomes a relative path', () => {
  assert.equal(rewriteHttpUrl('http://127.0.0.1:3080/api/x?y=1', BASE), '/api/x?y=1')
  assert.equal(rewriteHttpUrl('https://127.0.0.1:3080/x', BASE), '/x')
  assert.equal(rewriteHttpUrl('http://localhost:3080/x', BASE), '/x')
  assert.equal(rewriteHttpUrl('http://[::1]:3080/x', BASE), '/x')
  // No path after the authority: still same-origin root, not an empty string.
  assert.equal(rewriteHttpUrl('http://127.0.0.1:3080', BASE), '/')
  assert.equal(rewriteHttpUrl('http://127.0.0.1:3080?a=1', BASE), '/?a=1')
})

test('other ports, hosts and schemes are left alone', () => {
  // The wallpaper plugin serves media on a second port and the tunnel forwards
  // it; the proxy only reaches the base port, so rewriting would misroute it.
  assert.equal(rewriteHttpUrl('http://127.0.0.1:9230/ingest', BASE), 'http://127.0.0.1:9230/ingest')
  assert.equal(rewriteHttpUrl('http://192.168.2.4:3080/x', BASE), 'http://192.168.2.4:3080/x')
  assert.equal(rewriteHttpUrl('https://api.deepseek.com/v1', BASE), 'https://api.deepseek.com/v1')
  // Port-less loopback means :80, which is never the tunnel.
  assert.equal(rewriteHttpUrl('http://localhost/x', BASE), 'http://localhost/x')
  assert.equal(rewriteHttpUrl('/api/x', BASE), '/api/x')
  assert.equal(rewriteHttpUrl('blob:dsh-app://app/1', BASE), 'blob:dsh-app://app/1')
  assert.equal(rewriteHttpUrl('http://127.0.0.1:3080/x', 0), 'http://127.0.0.1:3080/x')
})

test('WebSocket URLs are re-pointed at the local Host', () => {
  // A WebSocket URL cannot be relative, so it goes to the Host's own port and
  // the proxy replays the upgrade with the remote cookie.
  assert.equal(rewriteWsUrl('ws://127.0.0.1:3080/api/remote.mux', BASE, LOCAL), 'ws://127.0.0.1:51423/api/remote.mux')
  assert.equal(rewriteWsUrl('wss://localhost:3080/a?b=1', BASE, LOCAL), 'ws://127.0.0.1:51423/a?b=1')
  // The shell origin carries no port at all; it is still the same server.
  assert.equal(rewriteWsUrl('wss://dsh-app/api/stream', BASE, LOCAL), 'ws://127.0.0.1:51423/api/stream')
  assert.equal(rewriteWsUrl('ws://127.0.0.1:3080', BASE, LOCAL), 'ws://127.0.0.1:51423/')
  assert.equal(rewriteWsUrl('ws://127.0.0.1:9230/devtools', BASE, LOCAL), 'ws://127.0.0.1:9230/devtools')
  assert.equal(rewriteWsUrl('ws://example.com/socket', BASE, LOCAL), 'ws://example.com/socket')
  assert.equal(rewriteWsUrl('ws://127.0.0.1:3080/x', BASE, 0), 'ws://127.0.0.1:3080/x')
})

test('the injected script is valid JavaScript and carries the ports', () => {
  const script = renderShimScript({ basePort: BASE, localPort: LOCAL })
  assert.doesNotThrow(() => new Function(script))
  assert.match(script, /"base":3080/)
  assert.match(script, /"local":51423/)
  // The shim must not rely on anything the page has already defined.
  assert.match(script, /XMLHttpRequest\.prototype\.open/)
  assert.match(script, /new Proxy\(OrigWebSocket/)
  assert.match(script, /"api":"\/remote-dsh\/api"/)
})

test('a window without a local port still renders a usable script', () => {
  // localPort is read from the Host service; if it ever comes back empty the
  // script must degrade to "http only" instead of throwing at boot.
  const script = renderShimScript({ basePort: BASE, localPort: 0 })
  assert.doesNotThrow(() => new Function(script))
  assert.equal(rewriteWsUrl('ws://127.0.0.1:3080/x', BASE, 0), 'ws://127.0.0.1:3080/x')
})