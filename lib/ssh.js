// The transport every remote operation shares: the system's own ssh client.
//
// Connection details (HostName, Port, User, IdentityFile, ProxyJump) all come
// from ~/.ssh/config, so the plugin only ever passes an alias. Using the system
// client instead of an in-process tunnel is deliberate: an in-process
// JavaScript tunnel that works in a unit test does not carry data inside the
// application process.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { logEvent, redact } from './log.js'

export function sshBin() {
  if (process.env.DSH_SSH_BIN) return process.env.DSH_SSH_BIN
  const win = process.env.SystemRoot ? join(process.env.SystemRoot, 'System32', 'OpenSSH', 'ssh.exe') : ''
  if (win && existsSync(win)) return win
  return 'ssh'
}

const BASE = [
  '-o', 'BatchMode=yes',
  '-o', 'ConnectTimeout=15',
  '-o', 'StrictHostKeyChecking=accept-new',
  '-o', 'ServerAliveInterval=20',
  '-o', 'ServerAliveCountMax=3',
]

// Options first, then `--`, the alias, and finally the remote command: ssh reads
// everything after the destination as the command, so the order matters.
export function sshArgs(alias, cmd, extraOptions = []) {
  const args = [...BASE, ...extraOptions, '--', alias]
  if (cmd !== undefined) args.push(cmd)
  return args
}

export function run(alias, cmd, timeoutMs = 30000) {
  return new Promise((resolve) => {
    const started = Date.now()
    const child = spawn(sshBin(), sshArgs(alias, cmd))
    let out = ''
    let settled = false
    const finish = (code, note = '') => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      logEvent('ssh', 'run', {
        alias, code, ms: Date.now() - started, note,
        cmd: redact(cmd).slice(0, 500),
        out: redact(out).slice(-1200),
      })
      resolve({ code, out })
    }
    const timer = setTimeout(() => {
      try { child.kill() } catch { /* gone */ }
      out += '\nTIMEOUT'
      finish(-1, 'timeout')
    }, timeoutMs)
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (out += d))
    child.on('error', (e) => { out += '\nSPAWN_ERROR ' + e.message; finish(-1, 'spawn-error') })
    child.on('close', (code) => finish(code))
  })
}
