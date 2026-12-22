// The exit control is cross-origin (the taken-over document belongs to the
// remote Host). Preflight carries no token and must still succeed; a real
// cross-site POST needs either the one-time token or same-origin metadata.
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { test } from 'node:test'
import { makeHandler } from '../lib/api.js'

function fakeRes() {
  return {
    headers: {},
    status: 0,
    body: '',
    setHeader(name, value) { this.headers[name.toLowerCase()] = value },
    writeHead(status) { this.status = status },
    end(body) { this.body = body ?? '' },
  }
}

function request({ method = 'POST', site = 'same-origin', token, body }) {
  const headers = { 'sec-fetch-site': site }
  if (token) headers['x-dsh-remote-token'] = token
  const req = body === undefined ? new Readable({ read() {} }) : Readable.from([Buffer.from(body)])
  req.method = method
  req.headers = headers
  return req
}

function harness(dispatch) {
  const calls = []
  const handler = makeHandler({
    dispatch: async (method, params, dir) => { calls.push({ method, params, dir }); return { ok: true } },
    installDir: '/dsh',
    tokenRef: { value: 'secret' },
  })
  return { handler, calls }
}

test('answers CORS preflight before the auth gate', async () => {
  const { handler, calls } = harness()
  const res = fakeRes()
  await handler(request({ method: 'OPTIONS', site: 'cross-site' }), res)
  assert.equal(res.status, 204)
  assert.equal(res.headers['access-control-allow-origin'], '*')
  assert.deepEqual(calls, [])
})

test('refuses a cross-site POST without the token', async () => {
  const { handler, calls } = harness()
  const res = fakeRes()
  await handler(request({ site: 'cross-site', body: '{"method":"state"}' }), res)
  assert.equal(res.status, 403)
  assert.deepEqual(calls, [])
})

test('accepts a cross-site POST carrying the token', async () => {
  const { handler, calls } = harness()
  const res = fakeRes()
  const body = JSON.stringify({ method: 'leave', params: {} })
  await handler(request({ site: 'cross-site', token: 'secret', body }), res)
  assert.equal(res.status, 200)
  assert.equal(calls[0].method, 'leave')
  assert.equal(calls[0].dir, '/dsh')
})

test('accepts a same-origin POST without the token', async () => {
  const { handler, calls } = harness()
  const res = fakeRes()
  const body = JSON.stringify({ method: 'hosts', params: {} })
  await handler(request({ site: 'same-origin', body }), res)
  assert.equal(res.status, 200)
  assert.equal(calls[0].method, 'hosts')
})
