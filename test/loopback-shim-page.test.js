// The generated shim, executed against a stub page. The pure-function tests in
// loopback-shim.test.js pin the URL rules; this one pins that the hooks are
// actually installed on the objects a plugin touches (fetch, XHR, WebSocket,
// element properties, setAttribute) — the rewrite is worth nothing if the shim
// throws at boot or patches the wrong place.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderShimScript } from '../lib/loopback-shim.js'

function stubPage() {
  const calls = { fetch: [], xhr: [], ws: [], es: [] }
  class Element {
    constructor() { this.attrs = {} }
    setAttribute(name, value) { this.attrs[name] = value }
  }
  class HTMLImageElement {
    constructor() { this._src = ''; this._srcset = '' }
    get src() { return this._src }
    set src(value) { this._src = value }
    get srcset() { return this._srcset }
    set srcset(value) { this._srcset = value }
  }
  class Xhr { open(method, url, ...rest) { calls.xhr.push([method, url, ...rest]) } }
  class WebSocket { constructor(url) { this.url = url; calls.ws.push(url) } }
  class EventSource { constructor(url) { this.url = url; calls.es.push(url) } }
  class Request { constructor(url, init) { this.url = url; Object.assign(this, init) } }
  const window = {
    fetch: (input, init) => { calls.fetch.push([input, init]); return Promise.resolve('ok') },
    XMLHttpRequest: Xhr,
    WebSocket,
    EventSource,
    CSSStyleDeclaration: undefined,
    HTMLImageElement,
    Element,
  }
  return { window, calls, Element, HTMLImageElement, Request }
}

function run(script, page) {
  const noopTimer = () => 0
  // Bare identifiers the page provides; injected so the script can run outside
  // a browser without touching the real network.
  const factory = new Function(
    'window', 'XMLHttpRequest', 'Element', 'Request', 'setTimeout', 'setInterval', 'CSSStyleDeclaration',
    script,
  )
  factory(page.window, page.window.XMLHttpRequest, page.Element, page.Request, noopTimer, noopTimer, undefined)
}

test('the shim hooks the URL surfaces a plugin actually uses', async () => {
  const page = stubPage()
  run(renderShimScript({ basePort: 3080, localPort: 51423 }), page)

  await page.window.fetch('http://127.0.0.1:3080/api/sessions.list')
  assert.equal(page.calls.fetch[0][0], '/api/sessions.list', 'fetch goes back through the Host')

  const xhr = new page.window.XMLHttpRequest()
  xhr.open('POST', 'http://localhost:3080/sidebar/api/x', true)
  assert.deepEqual(page.calls.xhr[0], ['POST', '/sidebar/api/x', true], 'XHR keeps its extra arguments')

  const socket = new page.window.WebSocket('ws://127.0.0.1:3080/api/remote.mux')
  assert.equal(socket.url, 'ws://127.0.0.1:51423/api/remote.mux', 'a WebSocket URL points at the Host port')

  const source = new page.window.EventSource('http://127.0.0.1:3080/api/stream')
  assert.equal(source.url, '/api/stream', 'EventSource is same-origin')

  const image = new page.window.HTMLImageElement()
  image.src = 'http://127.0.0.1:3080/scene-frame/tok'
  assert.equal(image.src, '/scene-frame/tok', 'an <img> URL becomes relative')

  const element = new page.window.Element()
  element.setAttribute('src', 'http://127.0.0.1:3080/scene-audio/tok')
  assert.equal(element.attrs.src, '/scene-audio/tok', 'setAttribute is covered too')
})

test('the shim leaves foreign URLs and other ports untouched', () => {
  const page = stubPage()
  run(renderShimScript({ basePort: 3080, localPort: 51423 }), page)

  const image = new page.window.HTMLImageElement()
  image.src = 'https://cdn.example.com/a.png'
  image.srcset = 'https://cdn.example.com/a.png 1x, http://127.0.0.1:9230/b.png 2x'
  assert.equal(image.src, 'https://cdn.example.com/a.png')
  // 9230 is the inspector, forwarded by the tunnel and not reachable through
  // the proxy's base port: rewriting it would send the request to the wrong place.
  assert.equal(image.srcset, 'https://cdn.example.com/a.png 1x, http://127.0.0.1:9230/b.png 2x')

  const socket = new page.window.WebSocket('ws://127.0.0.1:9230/devtools')
  assert.equal(socket.url, 'ws://127.0.0.1:9230/devtools')
})