// The auth front is what makes a cookie-less request to the tunnel work. These
// tests run a real HTTP server as the "remote", put the front in front of it, and
// check that the cookie is what actually changes — including for an upgrade,
// because the DSH window multiplexes over WebSocket.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import http from 'node:http'
import net from 'node:net'
import { createAuthFront, pickFreePort } from '../lib/auth-front.js'

const COOKIE = 'dsh_session=abc123'

function remoteDouble({ requireCookie = true } = {}) {
  const seen = []
  const server = http.createServer((req, res) => {
    seen.push({ url: req.url, cookie: req.headers.cookie || '', host: req.headers.host })
    if (requireCookie && req.headers.cookie !== COOKIE) {
      res.writeHead(401, { 'content-type': 'text/html' })
      res.end('<h1>Connect to this Host</h1>')
      return
    }
    res.writeHead(200, { 'content-type': 'text/plain' })
    res.end('ok:' + req.url)
  })
  // A real handshake: the front must forward the cookie on the upgrade too.
  server.on('upgrade', (req, socket) => {
    seen.push({ url: req.url, cookie: req.headers.cookie || '', upgrade: true })
    if (req.headers.cookie !== COOKIE) {
      socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n')
      return
    }
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n')
    socket.end()
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, seen, port: server.address().port })))
}

function get(port, path, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, headers }, (res) => {
      let body = ''
      res.on('data', (d) => { body += d })
      res.on('end', () => resolve({ status: res.statusCode, body, headers: res.headers }))
    })
    req.on('error', reject)
    req.end()
  })
}

test('a request without a cookie is authenticated by the front', async () => {
  const remote = await remoteDouble()
  const listenPort = await pickFreePort()
  const front = await createAuthFront({ listenPort, targetPort: remote.port, cookie: COOKIE })
  try {
    const denied = await get(remote.port, '/')       // the raw tunnel: 401 page
    assert.equal(denied.status, 401)
    const through = await get(listenPort, '/plugins/x.js')
    assert.equal(through.status, 200, 'the front supplies the cookie')
    assert.equal(through.body, 'ok:/plugins/x.js')
    assert.equal(remote.seen[1].cookie, COOKIE)
    // The authority the remote sees must stay the one its cookie was signed for.
    assert.equal(remote.seen[1].host, '127.0.0.1:' + listenPort)
  } finally {
    front.close(); remote.server.close()
  }
})

test('an incoming cookie is replaced, not appended to', async () => {
  const remote = await remoteDouble()
  const listenPort = await pickFreePort()
  const front = await createAuthFront({ listenPort, targetPort: remote.port, cookie: COOKIE })
  try {
    const answer = await get(listenPort, '/', { cookie: 'dsh-desktop-session=local-only' })
    assert.equal(answer.status, 200)
    assert.equal(remote.seen[0].cookie, COOKIE, 'the local session cookie must not leak alongside')
  } finally {
    front.close(); remote.server.close()
  }
})

test('the front can take its cookie after authenticating, and refusals say so', async () => {
  const remote = await remoteDouble()
  const listenPort = await pickFreePort()
  const front = await createAuthFront({ listenPort })      // no target yet
  try {
    const early = await get(listenPort, '/')
    assert.equal(early.status, 502, 'no tunnel target yet is a 502, not a hang')
    front.setTarget(remote.port)
    assert.equal((await get(listenPort, '/')).status, 401, 'no cookie yet: the remote refuses')
    front.setCookie(COOKIE)
    assert.equal((await get(listenPort, '/')).status, 200)
  } finally {
    front.close(); remote.server.close()
  }
})

test('WebSocket upgrades carry the same cookie', async () => {
  const remote = await remoteDouble()
  const listenPort = await pickFreePort()
  const front = await createAuthFront({ listenPort, targetPort: remote.port, cookie: COOKIE })
  try {
    const status = await new Promise((resolve, reject) => {
      const socket = net.connect(listenPort, '127.0.0.1', () => {
        socket.write('GET /api/remote.mux HTTP/1.1\r\nHost: 127.0.0.1:' + listenPort +
          '\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13' +
          '\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n')
      })
      let buffer = ''
      socket.on('data', (d) => {
        buffer += d
        if (buffer.includes('\r\n')) { socket.destroy(); resolve(buffer.split('\r\n')[0]) }
      })
      socket.on('error', reject)
      setTimeout(() => reject(new Error('no response')), 3000).unref()
    })
    assert.match(status, /101/, 'the handshake reached the remote authenticated')
    assert.equal(remote.seen.find((s) => s.upgrade).cookie, COOKIE)
  } finally {
    front.close(); remote.server.close()
  }
})

test('an occupied port is reported instead of crashing', async () => {
  const blocker = net.createServer()
  await new Promise((r) => blocker.listen(0, '127.0.0.1', r))
  const busy = blocker.address().port
  try {
    await assert.rejects(() => createAuthFront({ listenPort: busy }), (e) => e.code === 'EADDRINUSE')
  } finally {
    blocker.close()
  }
})