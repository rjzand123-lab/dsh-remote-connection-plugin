// The one-connection probe: prove the link, find dsh, and see whether web is
// running, all in a single ssh round trip. This is the speed fix for "连接很慢":
// the old probe ran `echo OK` and findDsh() as two separate connections.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PROBE_CMD, parseProbe } from '../lib/remote.js'

test('PROBE_CMD finds dsh with command -v, tolerates absence, and lists web rows', () => {
  assert.match(PROBE_CMD, /command -v dsh/)
  assert.match(PROBE_CMD, /\|\| true/, 'a missing dsh must not fail the whole probe')
  assert.match(PROBE_CMD, /grep .\[d\]sh/, 'process scan must not match the grep itself')
  assert.match(PROBE_CMD, /web/)
})

test('parseProbe: dsh present and web running', () => {
  const out = [
    'DSH=/usr/local/bin/dsh',
    '12345 bash -c dsh web --port 3080',
    '  67890 dsh web --no-open',
  ].join('\n')
  assert.deepEqual(parseProbe(out), { dshPath: '/usr/local/bin/dsh', running: true, pid: '12345' })
})

test('parseProbe: dsh present but web not running', () => {
  const out = 'DSH=/usr/bin/dsh\n'
  assert.deepEqual(parseProbe(out), { dshPath: '/usr/bin/dsh', running: false, pid: '' })
})

test('parseProbe: dsh missing, web not running', () => {
  const out = 'DSH=\n'
  assert.deepEqual(parseProbe(out), { dshPath: '', running: false, pid: '' })
})

test('parseProbe: garbage output never throws', () => {
  for (const bad of ['', null, undefined, 'no dsh here', 'DSH =/x']) {
    const r = parseProbe(bad)
    assert.equal(typeof r.dshPath, 'string')
    assert.equal(typeof r.running, 'boolean')
  }
})