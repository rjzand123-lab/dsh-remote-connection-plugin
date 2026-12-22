// Not every request that belongs to the remote carries a renderer marker.
//
// The failing case, straight from the log: `/mcp-connector/ui/?locale=zh-CN`
// arrived with `agent:"node"` and no Chromium markers, was judged LOCAL, and the
// local Host answered 401 — the MCP connector panel stayed blank while the remote
// served it fine (200, 323KB). The fix cannot be a path allowlist (that breaks on
// a rename), so the decision is made by asking the remote and keeping the answer
// only when the remote really serves it.
import assert from 'node:assert/strict'
import http from 'node:http'
import { test } from 'node:test'
import { probeable, shellLocalPath, proxyProbe } from '../lib/proxy.js'

const nodeClient = { url: '/mcp-connector/ui/?locale=zh-CN', method: 'GET', headers: { 'user-agent': 'node', accept: '*/*' } }

function listen(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler)
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }))
  })
}

function shutdown(server) {
  return new Promise((resolve) => { server.closeAllConnections?.(); server.close(() => resolve()) })
}

// Drives one probe through a real HTTP server (the fake-response route is not a
// stream, and proxyProbe pipes into the response), and reports what the client saw.
function probe(client, upstreamPort) {
  return new Promise((resolve, reject) => {
    const wrapper = http.createServer((req, res) => {
      proxyProbe(Object.assign(req, { url: client.url }), res, { port: upstreamPort, cookie: 'dsh_session=abc' }, () => {
        // What the water-fall would do: let the local Host answer.
        res.writeHead(499, { 'x-fell-back': '1' })
        res.end('LOCAL')
      })
    })
    wrapper.listen(0, '127.0.0.1', () => {
      const { port } = wrapper.address()
      http.get({ host: '127.0.0.1', port, path: client.url, headers: client.headers }, (answer) => {
        let body = ''
        answer.on('data', (d) => { body += d })
        answer.on('end', () => {
          wrapper.closeAllConnections?.()
          wrapper.close(() => resolve({ status: answer.statusCode, body, fellBack: answer.headers['x-fell-back'] === '1' }))
        })
      }).on('error', (error) => { wrapper.close(); reject(error) })
    })
  })
}

test('a node-side request for a remote-only panel is probe-eligible', () => {
  assert.equal(probeable(nodeClient), true)
  // The shell's own boot RPCs are not: they read THIS machine's settings.
  assert.equal(probeable({ url: '/api/settings/describe', method: 'GET', headers: { 'user-agent': 'node' } }), false)
  assert.equal(probeable({ url: '/api/remote.mux', method: 'GET', headers: { 'user-agent': 'node' } }), false)
  // Renderer requests already route themselves.
  assert.equal(probeable({ ...nodeClient, headers: { 'sec-fetch-dest': 'iframe' } }), false)
  // The control plane stays local, and a body cannot be replayed.
  assert.equal(probeable({ url: '/remote-dsh/api', method: 'GET', headers: {} }), false)
  assert.equal(probeable({ ...nodeClient, method: 'POST' }), false)
})

test('the shell-local allowlist is the boot handshake, not everything node sends', () => {
  for (const p of ['/api/account/getState', '/api/credentials/describe', '/api/llm/listConfigurableProviders',
    '/api/productAnalytics/enabled', '/api/productAnalytics/report', '/api/settings/describe', '/api/remote.mux']) {
    assert.equal(shellLocalPath(p), true, p)
  }
  for (const p of ['/mcp-connector/ui/', '/api/sessions.list', '/plugins/??x', '/api/settings/describeAll']) {
    assert.equal(shellLocalPath(p), false, p)
  }
})

test('the remote answer is kept when the remote serves the route', async () => {
  const { server, port } = await listen((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' })
    res.end('<html>' + req.url + '</html>')
  })
  try {
    const answer = await probe(nodeClient, port)
    assert.equal(answer.status, 200)
    assert.equal(answer.fellBack, false)
    assert.match(answer.body, /mcp-connector/)
  } finally {
    await shutdown(server)
  }
})

test('a 404 from the remote hands the request back to the local Host', async () => {
  const { server, port } = await listen((_req, res) => { res.writeHead(404); res.end('no') })
  try {
    const answer = await probe(nodeClient, port)
    assert.equal(answer.fellBack, true, 'the local Host must get its turn')
  } finally {
    await shutdown(server)
  }
})

test('a 401 from the remote is also "not served", not an answer', async () => {
  const { server, port } = await listen((_req, res) => { res.writeHead(401); res.end('<h1>Connect</h1>') })
  try {
    assert.equal((await probe(nodeClient, port)).fellBack, true)
  } finally {
    await shutdown(server)
  }
})

test('a dead tunnel falls back instead of failing the shell', async () => {
  // Nothing listens there: the shell's own plumbing must still work.
  const answer = await probe(nodeClient, 1)
  assert.equal(answer.fellBack, true)
})