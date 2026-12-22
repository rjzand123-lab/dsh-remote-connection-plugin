// launchDsh must report the exact pid ssh printed ($!), never a guess from
// `ps | head -1`. The runner is injected so no ssh or remote host is involved.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseLaunch } from '../lib/remote.js'

test('reads log path and exact pid from launch output', () => {
  assert.deepEqual(parseLaunch('LOGFILE=/root/.dsh/logs/remote-web-1.log PID=647053'), {
    logPath: '/root/.dsh/logs/remote-web-1.log', pid: '647053',
  })
})

test('leaves pid empty when ssh did not print it', () => {
  assert.deepEqual(parseLaunch('LOGFILE=/root/.dsh/logs/remote-web-2.log'), {
    logPath: '/root/.dsh/logs/remote-web-2.log', pid: '',
  })
  assert.deepEqual(parseLaunch(''), { logPath: '', pid: '' })
})
