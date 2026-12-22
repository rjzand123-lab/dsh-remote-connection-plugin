// Port ownership on the remote host.
//
// `ps` alone cannot say which `dsh web` instance holds a port: one host ran a
// `--port 0` instance while another process owned 3080, so stopping "the first
// ps row" killed the wrong process and the relaunch died on EADDRINUSE. The
// listener table is the authority, and a process may own several ports.
//
// Each `run()` is a fresh ssh connection (~0.4s), so the number of commands and
// the size of their output dominate latency. The full listener table is ~73
// rows of process detail on a busy host, which cost seconds to transfer; the
// queries here are narrowed to one pid or one port and trimmed server-side.
import { run } from './ssh.js'

// `--port 0` means "let the OS choose", so it names no port at all.
export function declaredPort(args) {
  const m = /--port[= ](\d+)/.exec(args || '')
  const port = m ? Number(m[1]) : 0
  return Number.isSafeInteger(port) && port > 0 ? port : 0
}

// Parse `ss -ltnp` / `netstat -ltnp` into the listening port each pid owns.
export function parseListeners(out) {
  const rows = []
  for (const raw of String(out || '').split(/\r?\n/)) {
    const line = raw.trim()
    if (!/LISTEN/i.test(line)) continue
    const head = line.split('users:')[0].split(/\s+/)
    let port = 0
    for (const field of head) {
      const m = /:(\d+)$/.exec(field)
      if (m && Number(m[1]) > 0) { port = Number(m[1]); break }
    }
    const ssPid = /pid=(\d+)/.exec(line)
    const netstatPid = /(\d+)\/\S+$/.exec(line)
    const pid = ssPid ? ssPid[1] : netstatPid ? netstatPid[1] : ''
    if (port && pid) rows.push({ port, pid })
  }
  return rows
}

// The launched port wins; otherwise the lowest owned port is the UI port, since
// dsh web binds auxiliary ports above its chosen one.
export function pickPort(args, ports) {
  const declared = declaredPort(args)
  if (declared && ports.includes(declared)) return declared
  if (ports.length) return Math.min(...ports)
  return declared
}

// One port, one line of output. `sport = :N` is supported by iproute2; the
// netstat fallback filters with grep so the payload stays small either way.
function portQuery(port) {
  const n = Number(port)
  return "ss -ltnp 'sport = :" + n + "' 2>/dev/null || netstat -ltnp 2>/dev/null | grep ':" + n + "'"
}

export async function portOwner(alias, port) {
  if (!(Number(port) > 0)) return ''
  const r = await run(alias, portQuery(port), 15000)
  const row = parseListeners(r.out).find((l) => l.port === Number(port))
  return row ? row.pid : ''
}

// Every port a pid listens on, ascending. `ss -ltnp` has no pid filter, so the
// table is grepped down to the owning pid's rows before it crosses the wire.
export async function portsOf(alias, pid) {
  if (!/^\d+$/.test(String(pid))) return []
  const r = await run(alias, "ss -ltnp 2>/dev/null | grep 'pid=" + pid + ",'", 15000)
  return parseListeners(r.out).filter((l) => l.pid === String(pid)).map((l) => l.port).sort((a, b) => a - b)
}

export async function waitPortFree(alias, port, tries = 20, waitMs = 500) {
  for (let i = 0; i < tries; i++) {
    if (!(await portOwner(alias, port))) return true
    await new Promise((r) => setTimeout(r, waitMs))
  }
  return false
}
