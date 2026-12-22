// Append-only diagnostic log for remote operations. The user can reproduce a
// failure and the agent can then read this file instead of guessing from a
// screenshot. Launch URLs carry root credentials, so every field is redacted
// before it reaches disk and output is truncated.
import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const MAX_BYTES = 1024 * 1024

export function logPath() {
  const home = process.env.DSH_HOME || join(homedir(), '.dsh')
  // Tests must never write fake `demo` hosts into the real diagnostic log: at one
  // point they made up half the file and hid the entries that mattered. `--test`
  // is present in execArgv for the whole run, including isolation=none.
  const underTest = process.env.DSH_REMOTE_CLIENT_TEST === '1' || process.execArgv.includes('--test')
  const name = underTest ? 'remote-client.test.log' : 'remote-client.log'
  return join(home, 'logs', name)
}

export function redact(value) {
  return String(value ?? '')
    .replace(/([?&]token=)[^\s"'&]+/gi, '$1***')
    .replace(/(x-dsh-remote-token["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, '$1***')
    .replace(/(set-cookie["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, '$1***')
}

function rotateIfNeeded(path) {
  try {
    if (statSync(path).size < MAX_BYTES) return
    renameSync(path, path + '.1')
  } catch {
    /* missing or locked: append anyway */
  }
}

export function logEvent(scope, event, fields = {}) {
  try {
    const path = logPath()
    mkdirSync(dirname(path), { recursive: true })
    rotateIfNeeded(path)
    const line = JSON.stringify({ ts: new Date().toISOString(), scope, event, ...fields })
    appendFileSync(path, redact(line).slice(0, 4000) + '\n', 'utf8')
  } catch {
    /* logging must never break the operation */
  }
}

export function errorText(error) {
  return error instanceof Error ? error.stack || error.message : String(error)
}
