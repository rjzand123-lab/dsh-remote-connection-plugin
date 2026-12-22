// The takeover selection is durable because the shell only performs its ready
// handshake once per launch: a choice made in the pane takes effect on the next
// start, and an exit must survive the restart that follows it.
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, dirname } from 'node:path'

export function statePath() {
  const home = process.env.DSH_HOME || join(homedir(), '.dsh')
  return join(home, 'remote-client.json')
}

// Absent or unreadable state means the local shell, never a failed takeover.
export function readState(path = statePath()) {
  try {
    const value = JSON.parse(readFileSync(path, 'utf8'))
    if (!value || typeof value !== 'object') return {}
    return {
      takeover: typeof value.takeover === 'string' && value.takeover ? value.takeover : undefined,
      allowNewerRemote: value.allowNewerRemote === true,
      startedByUs: typeof value.startedByUs === 'string' && value.startedByUs ? value.startedByUs : undefined,
      remotePort: Number.isSafeInteger(value.remotePort) ? value.remotePort : undefined,
    }
  } catch {
    return {}
  }
}

export function writeState(next, path = statePath()) {
  const value = {
    takeover: next.takeover,
    allowNewerRemote: next.allowNewerRemote === true,
    startedByUs: next.startedByUs,
    remotePort: next.remotePort,
  }
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n', 'utf8')
  return value
}

export function clearState(path = statePath()) {
  try {
    rmSync(path, { force: true })
    return true
  } catch {
    return false
  }
}
