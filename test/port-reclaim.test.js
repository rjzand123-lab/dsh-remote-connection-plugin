// Only something that PROVES it is our own leftover tunnel may be killed for the
// authority port. A wrong match here would kill an unrelated ssh session, so the
// matcher is tested against real command lines from the machine it runs on.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isStaleTunnel } from '../lib/port-reclaim.js'

const REAL = 'C:\\WINDOWS\\System32\\OpenSSH\\ssh.exe -o BatchMode=yes -o ConnectTimeout=15 -N -o ExitOnForwardFailure=yes ' +
  '-L 3080:127.0.0.1:3080 -L 9230:127.0.0.1:9230 -- root192.168.2.4'
const CTX = { alias: 'root192.168.2.4', port: 3080 }

test('the real leftover tunnel from this machine is recognised', () => {
  assert.equal(isStaleTunnel(REAL, CTX), true)
})

test('a ssh session for another host is left alone', () => {
  assert.equal(isStaleTunnel(REAL, { alias: 'root192.168.2.3', port: 3080 }), false)
})

test('a mapping for another port is left alone', () => {
  assert.equal(isStaleTunnel(REAL, { alias: 'root192.168.2.4', port: 3081 }), false)
  assert.equal(isStaleTunnel(REAL, { alias: 'root192.168.2.4', port: 9230 }), true,
    '9230 is also mapped by our tunnel — but the caller only asks about the base port')
})

test('an interactive ssh login is not a tunnel', () => {
  const interactive = 'ssh.exe -o BatchMode=yes -L 3080:127.0.0.1:3080 -- root192.168.2.4'
  assert.equal(isStaleTunnel(interactive, CTX), false, 'no -N: it has a shell, it is not our forwarder')
})

test('the alias must be the destination, not a fragment of another argument', () => {
  const other = 'ssh.exe -N -L 3080:127.0.0.1:3080 -- root192.168.2.44'
  assert.equal(isStaleTunnel(other, CTX), false)
  const fragment = 'ssh.exe -N -o ProxyCommand=root192.168.2.4 -L 3080:127.0.0.1:3080 -- otherhost'
  assert.equal(isStaleTunnel(fragment, CTX), false)
})

test('a non-ssh process is never a candidate', () => {
  assert.equal(isStaleTunnel('node server.js -N -L 3080:127.0.0.1:3080 -- root192.168.2.4', CTX), false)
  assert.equal(isStaleTunnel('', CTX), false)
  assert.equal(isStaleTunnel(REAL, {}), false)
})