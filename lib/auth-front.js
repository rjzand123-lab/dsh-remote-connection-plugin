// A cookie-injecting front for the tunnel.
//
// Why this exists: the remote Host authenticates with a session cookie signed
// over the authority it was reached on. The taken-over window lives at
// `dsh-app://app`, so it reaches the remote through the local Host (which adds
// the cookie) — but ANY request that escapes that road hits the SSH tunnel
// directly, carries no cookie, and gets the remote's 401 page. That escape
// happens constantly and from places a page script cannot reach:
//
//   - a plugin's own HTML document (the shim is not injected into it);
//   - an <iframe>/<a>/window.open/redirect to an absolute `127.0.0.1:<port>` URL;
//   - Location headers the remote itself emits;
//   - workers, beacons, prefetches, <img> inside remote-rendered markup.
//
// Rewriting URLs one by one is an endless whack-a-mole against code we do not
// own. So instead of patching requests, patch the ROAD: the tunnel listens on an
// internal port, and this front owns the port the remote's own authority names
// (3080). Every request — from the Host, from the page, from a remote document,
// from anything at all — lands here and leaves with the remote cookie attached.
// The cookie is the only thing that was ever missing, so this fixes the whole
// class at once, including plugins that do not exist yet.
import http from 'node:http'
import net from 'node:net'

const HOP_BY_HOP = ['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade']

function headersFor(raw, cookie, keepUpgrade = false) {
  const headers = {}
  for (const [key, value] of Object.entries(raw || {})) {
    const lower = key.toLowerCase()
    // `upgrade`/`connection` are hop-by-hop for a plain request but the very
    // substance of a handshake, so the upgrade path keeps them.
    if (HOP_BY_HOP.includes(lower) && !(keepUpgrade && (lower === 'upgrade' || lower === 'connection'))) continue
    headers[key] = value
  }
  // Replace, never append: the incoming cookie belongs to the LOCAL Host (or is
  // absent), and the remote would reject it alongside its own.
  if (cookie) headers.cookie = cookie
  else delete headers.cookie
  return headers
}

export function createAuthFront({ listenPort, targetPort = 0, cookie = '', host = '127.0.0.1' } = {}) {
  if (!listenPort) return Promise.reject(new Error('auth front needs listenPort'))
  let current = cookie
  let target = Number(targetPort) || 0
  let closed = false

  const server = http.createServer((req, res) => {
    if (!target) {
      res.writeHead(502, { 'content-type': 'text/plain;charset=utf-8' })
      res.end('auth front has no tunnel target yet')
      return
    }
    const upstream = http.request({
      host,
      port: target,
      method: req.method,
      path: req.url,
      headers: headersFor(req.headers, current),
    }, (answer) => {
      const headers = {}
      for (const [key, value] of Object.entries(answer.headers)) {
        if (HOP_BY_HOP.includes(key.toLowerCase())) continue
        headers[key] = value
      }
      res.writeHead(answer.statusCode || 502, answer.statusMessage, headers)
      answer.pipe(res)
    })
    upstream.on('error', (error) => {
      if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain;charset=utf-8' })
      res.end('auth front upstream error: ' + String(error && error.message))
    })
    req.pipe(upstream)
  })

  // WebSockets cannot be replayed by an HTTP proxy, so the handshake is written
  // by hand with the same injected cookie and the two sockets are then joined.
  server.on('upgrade', (req, socket, head) => {
    const upstream = net.connect(target, host)
    const fail = (why) => {
      try { socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n' + why) } catch { /* gone */ }
      upstream.destroy()
    }
    upstream.on('error', () => fail('upstream error'))
    socket.on('error', () => upstream.destroy())
    upstream.on('connect', () => {
      const headers = headersFor(req.headers, current, true)
      const lines = [req.method + ' ' + req.url + ' HTTP/1.1']
      for (const [key, value] of Object.entries(headers)) {
        if (Array.isArray(value)) for (const one of value) lines.push(key + ': ' + one)
        else lines.push(key + ': ' + value)
      }
      upstream.write(lines.join('\r\n') + '\r\n\r\n')
      if (head && head.length) upstream.write(head)
      upstream.pipe(socket)
      socket.pipe(upstream)
    })
  })

  return new Promise((resolve, reject) => {
    const onError = (error) => {
      server.removeListener('listening', onListening)
      reject(error)
    }
    const onListening = () => {
      server.removeListener('error', onError)
      server.on('error', () => { /* a later error must not crash the Host */ })
      resolve({
        port: listenPort,
        get targetPort() { return target },
        setTarget(value) { target = Number(value) || 0 },
        setCookie(value) { current = value || '' },
        get cookie() { return current },
        close() {
          if (closed) return
          closed = true
          try { server.close() } catch { /* gone */ }
        },
      })
    }
    server.once('error', onError)
    server.once('listening', onListening)
    server.listen(listenPort, host)
  })
}

// A port the tunnel can own privately. Race-free enough for a loopback listener:
// the socket is closed only after the OS has named it.
export function pickFreePort(host = '127.0.0.1') {
  return new Promise((resolve, reject) => {
    const probe = net.createServer()
    probe.on('error', reject)
    probe.listen(0, host, () => {
      const port = probe.address().port
      probe.close(() => resolve(port))
    })
  })
}