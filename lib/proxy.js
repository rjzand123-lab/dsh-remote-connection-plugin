// Whole-origin proxy: the Desktop shell always talks to its own local Host
// (ready.url is built from ctx.webServer.port, not from authenticatedUrl, and
// will-navigate refuses any origin but `dsh-app://app`), so a takeover cannot
// repoint the window. What it CAN do is make the local Host answer like the
// remote: every renderer request for the Host reaches the Host's
// `webserver/request` / `webserver/upgrade` water-falls, so forwarding them all
// to the SSH tunnel — with the remote cookie, since the shell's
// `dsh-desktop-session` is local-only — turns the local Host into a mirror of
// the remote one. That covers the whole data plane (`/api` HTTP + WebSocket)
// AND the revisioned plugin bundles (`plugins/??…&rev=…`) the remote boot graph
// references, which is what makes remote-only plugins appear in the window.
import http from 'node:http'
import net from 'node:net'
import { logEvent } from './log.js'

// The takeover's own control API (the pane and the exit overlay) stays local.
const CONTROL_PREFIX = '/remote-dsh'
const DESKTOP_COOKIE = 'dsh-desktop-session='

export function proxyPath(url) {
  if (typeof url !== 'string') return false
  const path = url.split('?')[0]
  if (path === CONTROL_PREFIX || path.startsWith(CONTROL_PREFIX + '/')) return false
  return true
}

// Two different clients share this surface. The renderer fetches through the
// `dsh-app://app` protocol handler (Chromium's own headers survive that hop),
// while the shell's own main process calls the Host with Node's fetch for its
// startup welcome (settings, providers, analytics). Only the renderer's requests
// may be answered by the remote: the main process reads its own Host's settings
// and a non-2xx there is fatal ("desktop welcome: Web request failed").
//
// Node's fetch must not be mistaken for Chromium: undici DOES send
// `sec-fetch-mode: cors` (observed in the log: agent "node", mode "cors"), so
// request metadata alone cannot decide. What only Chromium sends is a client
// hint (`sec-ch-ua`), the `dsh-app://` referrer, a `sec-fetch-dest` (undici never
// sends one, Chromium always does — empty for fetch/XHR), or a Chrome/Electron
// product token in the agent string.
export function rendererRequest(req) {
  const headers = req?.headers ?? {}
  if (typeof headers.referer === 'string' && headers.referer.startsWith('dsh-app://')) return true
  if (typeof headers['sec-ch-ua'] === 'string') return true
  if (typeof headers['sec-fetch-dest'] === 'string') return true
  const agent = typeof headers['user-agent'] === 'string' ? headers['user-agent'] : ''
  return agent.includes('Electron/') || agent.includes('Chrome/')
}

// The whole routing decision, in one place so a test can pin it: a renderer
// request for anything but the takeover's own control API is answered by the
// remote. The desktop cookie is deliberately NOT part of the test — Chromium
// omits cookies on `crossorigin` subresources and on `credentials: 'omit'`
// requests, and requiring it sent exactly those to the LOCAL Host, which then
// answered a remote-only feature from the local profile (or 404). The cookie is
// substituted with the remote one on the way out anyway (upstreamHeaders).
export function remoteAnswer(req) {
  return proxyPath(req.url) && rendererRequest(req)
}

// Statuses that mean "this Host does not serve this route" rather than "here is
// your answer". A probe that gets one of these has learned nothing except that the
// remote has no such thing.
const NOT_SERVED = new Set([400, 401, 403, 404, 405, 410, 501])

// Requests the shell's OWN main process makes while booting. It reads THIS
// machine's settings, providers and credentials to start, so a remote answer
// there is not just wrong, it is the shell reading someone else's profile. They
// are named here rather than derived, because "which requests are the shell
// talking to itself" is a fact about the client, not something a request carries.
// If a future shell renames them they simply go remote and come back with the
// remote's data — degraded, not broken.
const SHELL_LOCAL = [
  /^\/api\/account\/getState\b/,
  /^\/api\/credentials\/describe\b/,
  /^\/api\/llm\/listConfigurableProviders\b/,
  /^\/api\/productAnalytics\/(enabled|report)\b/,
  /^\/api\/settings\/describe\b/,
  /^\/api\/remote\.mux\b/,
]

export function shellLocalPath(url) {
  const path = String(url || '').split('?')[0]
  return SHELL_LOCAL.some((re) => re.test(path))
}

// Not every request that belongs to the remote carries a renderer marker. The
// shell's MAIN process fetches a plugin's panel HTML itself (Node fetch: no client
// hints, no `dsh-app://` referrer), and that panel may exist ONLY on the remote —
// the local Host answers 401/404 and the panel stays blank, which is exactly the
// "some pages just don't open" symptom. Deciding this by path name would break the
// day a route is renamed, so the decision is made by ASKING: send the request to
// the remote and keep the answer only if the remote actually serves it. Otherwise
// the local Host gets its turn, exactly as before. Only body-less methods can be
// replayed this way without buffering a body.
export function probeable(req) {
  if (rendererRequest(req)) return false
  if (!proxyPath(req.url)) return false
  if (shellLocalPath(req.url)) return false
  const method = String(req.method || 'GET').toUpperCase()
  return method === 'GET' || method === 'HEAD'
}

function fromShell(req) {
  const cookie = req.headers?.cookie
  return typeof cookie === 'string' && cookie.includes(DESKTOP_COOKIE)
}

function upstreamHeaders(req, port, cookie) {
  const headers = { ...req.headers }
  for (const name of ['host', 'origin', 'referer', 'cookie', 'sec-fetch-site', 'sec-fetch-mode', 'sec-fetch-dest']) {
    delete headers[name]
  }
  headers.host = '127.0.0.1:' + port
  headers.origin = 'http://127.0.0.1:' + port
  headers.cookie = cookie
  return headers
}

export function proxyRequest(req, res, { port, cookie }) {
  const upstream = http.request({
    host: '127.0.0.1',
    port,
    method: req.method,
    path: req.url,
    headers: upstreamHeaders(req, port, cookie),
  }, (response) => {
    const headers = { ...response.headers }
    // Remote session cookies belong to the remote authority; leaking them into
    // the local origin would collide with the shell's own cookie jar.
    delete headers['set-cookie']
    // Hop-by-hop framing is Node's job on this side of the proxy.
    delete headers['transfer-encoding']
    delete headers.connection
    delete headers['keep-alive']
    res.writeHead(response.statusCode || 502, headers)
    response.pipe(res)
  })
  upstream.on('error', (error) => {
    if (res.headersSent) {
      res.destroy()
      return
    }
    res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
    res.end('remote Host unreachable: ' + String(error?.message || error))
  })
  req.on('aborted', () => upstream.destroy())
  res.on('close', () => upstream.destroy())
  req.pipe(upstream)
}

// The probe: ask the remote, and hand the request back to the local Host only when
// the remote says it has no such route. The fallback is the Host's own water-fall
// `next()` — the local Host does NOT listen on a TCP port in this shell (it serves
// through an in-process handler), so "ask local over http" is not an option here.
export function proxyProbe(req, res, { port, cookie }, onUnserved) {
  let settled = false
  const upstream = http.request({
    host: '127.0.0.1',
    port,
    method: req.method,
    path: req.url,
    headers: upstreamHeaders(req, port, cookie),
  }, (response) => {
    if (settled) { response.resume(); return }
    if (NOT_SERVED.has(response.statusCode)) {
      settled = true
      response.resume()
      onUnserved('status ' + response.statusCode)
      return
    }
    settled = true
    const headers = { ...response.headers }
    delete headers['set-cookie']
    delete headers['transfer-encoding']
    delete headers.connection
    delete headers['keep-alive']
    res.writeHead(response.statusCode || 502, headers)
    response.pipe(res)
  })
  // A dead tunnel must not make the shell's own plumbing fail: unconsumed is the
  // same as "the remote does not serve it", so the local Host answers.
  upstream.on('error', (error) => {
    if (settled) return
    settled = true
    onUnserved('upstream ' + String(error?.message || error))
  })
  res.on('close', () => { if (!settled) upstream.destroy() })
  upstream.end()
}

export function proxyUpgrade(req, socket, head, { port, cookie }) {
  const upstream = net.connect({ host: '127.0.0.1', port })
  let open = false
  const fail = () => {
    if (open) return
    open = true
    try { socket.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\nContent-Length: 0\r\n\r\n') } catch { /* gone */ }
    upstream.destroy()
  }
  upstream.on('error', fail)
  upstream.on('connect', () => {
    open = true
    const headers = upstreamHeaders(req, port, cookie)
    const lines = [req.method + ' ' + req.url + ' HTTP/1.1']
    for (const [name, value] of Object.entries(headers)) {
      if (value === undefined) continue
      if (Array.isArray(value)) for (const item of value) lines.push(name + ': ' + item)
      else lines.push(name + ': ' + value)
    }
    upstream.write(lines.join('\r\n') + '\r\n\r\n')
    if (head && head.length) upstream.write(head)
    upstream.pipe(socket)
    socket.pipe(upstream)
  })
  socket.on('error', () => upstream.destroy())
  socket.on('close', () => upstream.destroy())
  upstream.on('close', () => { try { socket.destroy() } catch { /* gone */ } })
}

// Install the two water-fall listeners for one active tunnel. Returns the
// disposer; the takeover's exit path runs it before the process restarts.
export function installDataProxy(ctx, { port, cookie }) {
  const target = { port, cookie }
  // One line each for the first HTTP and first WebSocket request: the next
  // boot's log then says whether the window really routed its data here, which
  // is the difference between "takeover installed" and "takeover working".
  let sawHttp = false
  let sawUpgrade = false
  // Every path that was answered LOCALLY is logged once. This used to be a
  // single line for the very first one, which hid the case that matters: a
  // renderer request that was NOT recognised and quietly got the local Host's
  // answer — a remote-only feature then renders from local data or 404s, with
  // nothing in the log to show it happened.
  const localPaths = new Set()
  // Paths a probe sent back to the local Host, deduped the same way.
  const localProbes = new Set()
  const LOCAL_PATH_CAP = 400
  const logLocal = (req) => {
    if (localPaths.size >= LOCAL_PATH_CAP) return
    const key = req.method + ' ' + req.url
    if (localPaths.has(key)) return
    localPaths.add(key)
    logEvent('proxy', 'pass-local', {
      path: req.url,
      method: req.method,
      renderer: rendererRequest(req),
      cookie: fromShell(req),
      dest: req.headers['sec-fetch-dest'],
      agent: String(req.headers['user-agent'] ?? '').slice(0, 32),
    })
  }
  // Status lines are deduped: an endpoint polled every second used to write
  // thousands of identical rows and pushed everything else out of the readable
  // window (the 400s from one broken remote route were 30% of the file). The
  // first few of each (path, status) survive, then every 100th with a count.
  const statusSeen = new Map()
  const logStatus = (path, status) => {
    const key = status + ' ' + path
    const seen = (statusSeen.get(key) || 0) + 1
    statusSeen.set(key, seen)
    if (seen <= 3 || seen % 100 === 0) logEvent('proxy', 'status', { path, status, n: seen })
  }
  // The first few decisions are traced with the evidence behind them (which
  // marker identified the caller, or none did) plus the answer that came back.
  // Two clients share this surface and their failure modes are opposite, so the
  // classification has to be verifiable from the log alone.
  let traced = 0
  const trace = (req, note) => {
    if (traced >= 12) return
    traced += 1
    logEvent('proxy', 'trace', {
      path: req.url,
      method: req.method,
      agent: String(req.headers['user-agent'] ?? '').slice(0, 48),
      mode: req.headers['sec-fetch-mode'],
      chua: Boolean(req.headers['sec-ch-ua']),
      dest: req.headers['sec-fetch-dest'],
      referer: String(req.headers.referer ?? '').slice(0, 32),
      cookie: fromShell(req),
      renderer: rendererRequest(req),
      note,
    })
  }
  const disposeRequest = ctx.on('webserver/request', (req, res, next) => {
    if (remoteAnswer(req)) {
      if (!sawHttp) { sawHttp = true; logEvent('proxy', 'first-request', { path: req.url, port }) }
      trace(req, 'remote')
      res.on('finish', () => logStatus(req.url, res.statusCode))
      proxyRequest(req, res, target)
      return
    }
    // No renderer marker, but the remote may still be the only Host that has this
    // route (a plugin panel fetched by the shell's main process). Ask, and fall
    // back to the local Host when the remote says it has nothing there.
    if (probeable(req)) {
      if (!sawHttp) { sawHttp = true; logEvent('proxy', 'first-request', { path: req.url, port }) }
      trace(req, 'probe')
      res.on('finish', () => logStatus(req.url, res.statusCode))
      return proxyProbe(req, res, target, (why) => {
        if (!localProbes.has(req.url) && localProbes.size < 40) {
          localProbes.add(req.url)
          logEvent('proxy', 'probe-local', { path: req.url, why })
        }
        logLocal(req)
        next()
      })
    }
    if (proxyPath(req.url)) logLocal(req)
    trace(req, 'local')
    return next()
  })
  const disposeUpgrade = ctx.on('webserver/upgrade', (req, socket, head, _peer, next) => {
    if (!remoteAnswer(req)) {
      if (proxyPath(req.url)) logLocal(req)
      return next()
    }
    if (!sawUpgrade) { sawUpgrade = true; logEvent('proxy', 'first-upgrade', { path: req.url, port }) }
    proxyUpgrade(req, socket, head, target)
  })
  return () => {
    disposeRequest()
    disposeUpgrade()
  }
}
