import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readState, writeState, clearState } from '../lib/state.js'

const dir = mkdtempSync(join(tmpdir(), 'remote-client-state-'))
const path = join(dir, 'remote-client.json')

assert.deepEqual(readState(path), {})

writeState({ takeover: 'root192.168.2.4', allowNewerRemote: true, startedByUs: '123', remotePort: 3080 }, path)
assert.deepEqual(readState(path), {
  takeover: 'root192.168.2.4',
  allowNewerRemote: true,
  startedByUs: '123',
  remotePort: 3080,
})

writeState({ takeover: 'a' }, path)
assert.equal(readState(path).allowNewerRemote, false)

writeFileSync(path, 'not json', 'utf8')
assert.deepEqual(readState(path), {})

clearState(path)
assert.deepEqual(readState(path), {})

const written = writeState({ takeover: 'x' }, path)
assert.equal(written.takeover, 'x')
assert.equal(JSON.parse(readFileSync(path, 'utf8')).takeover, 'x')

console.log('state persistence OK')
