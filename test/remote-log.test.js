// The connect modal can surface the remote's own web log tail through
// `remote-log`. What matters for the commit: the method is registered, it
// redacts token-bearing lines before they reach the pane, and empty/whitespace
// lines never pollute the output box.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const indexSource = readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')

test('dispatch registers remote-log for the connect modal', () => {
  assert.match(indexSource, /method === 'remote-log'/)
  assert.match(indexSource, /return remoteLog\(params\.alias\)/)
})

test('remoteLog redacts tokens and filters blank lines', async () => {
  // remoteLog itself shells out to ssh, so we exercise the same redaction and
  // filtering it applies inline (redact + split/filter/slice) on a sample.
  const { redact } = await import('../lib/log.js')
  const sample = [
    'DSH web listening on http://127.0.0.1:3080/?token=sekrit123',
    '   ',
    'another line with 12345 numbers',
    '',
  ].join('\n')
  const out = redact(sample).split(/\r?\n/).filter((l) => l.trim()).slice(-40)
  assert.ok(!out.join('\n').includes('token=sekrit123'), 'token must be redacted')
  assert.equal(out.length, 2, 'blank/whitespace lines are dropped')
  assert.ok(out[0].includes('token=***'))
})

test('client asks the Host for remote-log with the selected alias', () => {
  const clientSource = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
  assert.match(clientSource, /call\('remote-log'/)
  assert.match(clientSource, /alias: alias/)
  assert.match(clientSource, /查看远端日志/)
})