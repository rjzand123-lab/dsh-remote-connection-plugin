// Reclaiming the authority port from a tunnel an earlier launch left behind.
//
// The tunnel is an `ssh -N -L 3080:127.0.0.1:3080 … -- <alias>` child. When the
// desktop process dies hard (crash, kill, or a relaunch that outlived its child),
// that ssh can survive and keep holding 127.0.0.1:3080. The auth front then
// cannot bind, the takeover silently degrades to a cookie-less direct tunnel, and
// the user sees 401 pages again — for a reason that has nothing to do with them.
//
// So the port is reclaimed, but only from something that PROVES it is our own
// tunnel: an ssh process whose command line carries this alias, `-N`, and the
// exact `-L <port>:127.0.0.1:` mapping. Anything else (another ssh, another port,
// a real local server) is left strictly alone and reported instead.
import { execFile } from 'node:child_process'

export function isStaleTunnel(commandLine, { alias, port } = {}) {
  const line = String(commandLine || '')
  if (!line || !alias || !port) return false
  if (!/\bssh(\.exe)?\b/i.test(line)) return false
  if (!/(^|\s)-N(\s|$)/.test(line)) return false
  // The alias must be the trailing destination argument, not a substring.
  if (!new RegExp('(?:^|\\s)--?\\s*' + alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*$').test(line)) return false
  // The exact local:remote mapping for the port we are about to own.
  const mapping = '-L ' + port + ':127.0.0.1:'
  return line.includes(mapping)
}

function listCommands(platform) {
  return new Promise((resolve) => {
    if (platform === 'win32') {
      const script = 'Get-CimInstance Win32_Process -Filter "Name = \'ssh.exe\'" | ' +
        'Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress'
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { timeout: 15000, windowsHide: true },
        (error, stdout) => resolve(error ? [] : parseWindows(stdout)))
      return
    }
    execFile('ps', ['-axo', 'pid=,command='], { timeout: 15000 }, (error, stdout) => {
      if (error) { resolve([]); return }
      resolve(String(stdout).split(/\r?\n/).map((line) => {
        const match = /^\s*(\d+)\s+(.*)$/.exec(line)
        return match ? { pid: Number(match[1]), commandLine: match[2] } : null
      }).filter(Boolean))
    })
  })
}

function parseWindows(stdout) {
  try {
    const value = JSON.parse(String(stdout).trim() || '[]')
    const rows = Array.isArray(value) ? value : [value]
    return rows.filter(Boolean).map((row) => ({ pid: Number(row.ProcessId), commandLine: String(row.CommandLine || '') }))
  } catch {
    return []
  }
}

export async function reclaimStaleTunnel({ alias, port, platform = process.platform } = {}) {
  const rows = await listCommands(platform)
  const victims = rows.filter((row) => isStaleTunnel(row.commandLine, { alias, port }))
  const killed = []
  for (const row of victims) {
    try {
      process.kill(row.pid)
      killed.push(row.pid)
    } catch { /* already gone */ }
  }
  // Give the OS a moment to release the socket before the caller retries bind.
  if (killed.length) await new Promise((r) => setTimeout(r, 400))
  return { killed, scanned: rows.length }
}