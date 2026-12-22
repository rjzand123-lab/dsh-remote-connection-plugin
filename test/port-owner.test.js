// Port ownership parsing. `ps` alone cannot tell which `dsh web` holds a port:
// on the real host one instance ran with `--port 0` while another owned 3080,
// and picking the wrong pid made the restart kill an unrelated process.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseListeners, declaredPort, pickPort } from '../lib/ports.js'

const SS = [
  'State  Recv-Q Send-Q Local Address:Port Peer Address:PortProcess',
  'LISTEN 0      511        127.0.0.1:3080      0.0.0.0:*    users:(("node-MainThread",pid=3784392,fd=21))',
  'LISTEN 0      511            [::1]:8080         [::]:*    users:(("node",pid=42,fd=9))',
  'ESTAB  0      0        127.0.0.1:3080    127.0.0.1:51234 users:(("node",pid=3784392,fd=22))',
].join('\n')

test('parses listening port owners and ignores established connections', () => {
  assert.deepEqual(parseListeners(SS), [{ port: 3080, pid: '3784392' }, { port: 8080, pid: '42' }])
})

test('parses netstat output too', () => {
  const netstat = 'tcp 0 0 127.0.0.1:3080 0.0.0.0:* LISTEN 3784392/node'
  assert.deepEqual(parseListeners(netstat), [{ port: 3080, pid: '3784392' }])
})

test('returns nothing when no listener can be identified', () => {
  assert.deepEqual(parseListeners(''), [])
  assert.deepEqual(parseListeners('LISTEN 0 511 127.0.0.1:3080 0.0.0.0:*'), [])
})

test('--port 0 declares no port and must not be treated as one', () => {
  assert.equal(declaredPort('web --port 0 --host 127.0.0.1'), 0)
  assert.equal(declaredPort('web --no-open'), 0)
  assert.equal(declaredPort('web --port=3080'), 3080)
  assert.equal(declaredPort('web --port 3080'), 3080)
})

// Live host: one `dsh web --port 3080` process also listened on 43741 and
// 40627, so "the last port seen for this pid" picked the wrong one and the
// tunnel would have pointed at an auxiliary port.
test('the launched --port wins over auxiliary listeners of the same process', () => {
  assert.equal(pickPort('dsh web --port 3080 --host 127.0.0.1', [3080, 40627, 43741]), 3080)
})

test('an undeclared port falls back to the lowest owned port', () => {
  assert.equal(pickPort('dsh web --port 0', [40627, 43741]), 40627)
  assert.equal(pickPort('dsh web', [43741]), 43741)
  assert.equal(pickPort('dsh web', []), 0)
})

