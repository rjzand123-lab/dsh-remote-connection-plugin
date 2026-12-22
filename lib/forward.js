// The tunnel: forward the remote port to the SAME local port.
//
// The remote Host signs its session cookie over the authority (host:port) it was
// reached on, so a tunnel to a different local port would produce a cookie the
// server rejects with 401. Keeping the port identical is what makes the cookie
// valid through the tunnel.
import { spawn } from 'node:child_process'
import net from 'node:net'
import { sshBin, sshArgs } from './ssh.js'
import { logEvent } from './log.js'

// A tunnel that dies takes the whole window with it: the proxy dials
// 127.0.0.1:<port> on every request, so once the ssh child is gone every answer
// is a 502 until the desktop is restarted. The child can die on its own (link
// flap, router dropping the NAT entry, the server restarting sshd), so it is
// supervised here and re-established with a bounded backoff. Reconnects are
// logged because "some features stopped responding" is exactly this event.
const MAX_ATTEMPTS = 10

function canConnect(port) {
  return new Promise((resolve) => {
    const socket = net.connect(port, '127.0.0.1')
    const done = (ok) => { socket.destroy(); resolve(ok) }
    socket.setTimeout(800, () => done(false))
    socket.on('connect', () => done(true))
    socket.on('error', () => done(false))
  })
}

async function waitPort(port, timeoutMs, closed) {
  const outcome = await Promise.race([
    (async () => {
      const deadline = Date.now() + timeoutMs
      while (Date.now() < deadline) {
        if (await canConnect(port)) return 'up'
        await new Promise((r) => setTimeout(r, 300))
      }
      return 'timeout'
    })(),
    closed.then((code) => 'exit:' + code),
  ])
  if (outcome === 'up') return
  if (outcome === 'timeout') throw new Error('等待本地转发端口 ' + port + ' 超时')
  throw new Error('ssh 转发进程退出（code ' + outcome.slice(5) + '）')
}

export async function openForward(alias, port, extraPorts = [], options = {}) {
  // `localPort` lets the tunnel own a PRIVATE local port while the port the
  // remote's authority names (3080) is owned by the auth front. The cookie stays
  // valid because ssh -L does not touch the Host header: the browser (or the
  // front) still says `Host: 127.0.0.1:3080`, which is what the remote signs.
  const localPort = Number(options.localPort) || Number(port)
  // Reuse an existing tunnel on the same loopback port: after a takeover has
  // already forwarded this port (and its siblings) before the shell restarted,
  // spawning a second -L would instantly die on ExitOnForwardFailure while
  // waitPort would still see the first tunnel's socket. Detect the live socket
  // first and share it; the takeover's state owns its close.
  //
  // `reused` tells the caller the socket was already there: it may be a tunnel
  // this plugin opened before a restart, or an unrelated local program that
  // happens to hold the same port. Authentication is what separates the two,
  // and takeover.js turns a failure on a reused port into that explanation.
  //
  // A reused tunnel has no child in THIS process, so it cannot be supervised:
  // if it dies, nothing brings it back. Say so once, so a later "everything is
  // 502" is explained instead of mysterious.
  if (await canConnect(localPort)) {
    logEvent('tunnel', 'reused', { alias, port: localPort, remote: port, supervised: false })
    return { port: localPort, remotePort: port, reused: true, supervised: false, close() { /* owned by the boot tunnel */ } }
  }
  // Measured on a high-latency link: a 1MB asset crossed this tunnel in ~60ms,
  // so compression added latency without helping throughput. Keepalives are
  // still worth it, because an idle tunnel can otherwise be dropped by the
  // router/NAT and the pane silently goes blank.
  //
  // A remote plugin may serve heavy media on a SECOND loopback port. Its URLs
  // are absolute, so the browser dials that port on the LOCAL machine: without a
  // forward the request hits a dead local port. The port must match on both
  // sides, because the remote signs its cookie over that authority.
  const forwards = [localPort, ...extraPorts.filter((p) => Number(p) > 0 && Number(p) !== Number(port))]
  // `mapping` lets the caller decide, per extra port, whether the local port is
  // the same number (no auth front on it) or a private one behind a front. The
  // base port goes first so a failing `-L` names the port that matters most.
  const pairs = [{ local: localPort, remote: port },
    ...(Array.isArray(options.mapping) && options.mapping.length
      ? options.mapping
      : forwards.slice(1).map((p) => ({ local: p, remote: p })))]
  const extra = [
    '-N',
    '-o', 'ExitOnForwardFailure=yes',
    '-o', 'ServerAliveInterval=15',
    '-o', 'ServerAliveCountMax=4',
    '-o', 'TCPKeepAlive=yes',
    ...pairs.flatMap(({ local, remote }) => ['-L', local + ':127.0.0.1:' + remote]),
  ]
  const args = sshArgs(alias, undefined, extra)
  let stopped = false
  let attempt = 0
  let child = null
  let broken = false
  const spawnTunnel = () => {
    const proc = spawn(sshBin(), args)
    child = proc
    proc.stderr.on('data', (d) => { err = (err + d).slice(-4000) })
    proc.on('error', (e) => { err += e.message })
    proc.on('close', (code) => {
      if (stopped || broken || child !== proc) return
      // A deliberate close() sets `stopped`; anything else is the tunnel falling
      // over with the window still open.
      if (attempt >= MAX_ATTEMPTS) {
        logEvent('tunnel', 'gave-up', { alias, port, attempts: attempt, code })
        broken = true
        return
      }
      const delay = Math.min(1000 * 2 ** attempt, 30000)
      attempt += 1
      logEvent('tunnel', 'lost', { alias, port, code, attempt, retryInMs: delay })
      const timer = setTimeout(async () => {
        if (stopped) return
        spawnTunnel()
        try {
          await waitPort(localPort, 15000, new Promise((resolve) => child.once('close', resolve)))
          attempt = 0
          logEvent('tunnel', 'restored', { alias, port: localPort })
        } catch (error) {
          logEvent('tunnel', 'retry-failed', { alias, port: localPort, error: error.message })
        }
      }, delay)
      timer.unref?.()
    })
  }
  let err = ''
  spawnTunnel()
  const closed = new Promise((resolve) => child.on('close', (code) => resolve(code)))
  try {
    await waitPort(localPort, 15000, closed)
  } catch (e) {
    stopped = true
    try { child.kill() } catch { /* gone */ }
    throw new Error(e.message + (err.trim() ? ': ' + err.trim().split(/\r?\n/)[0] : ''))
  }
  return {
    port: localPort,
    remotePort: port,
    reused: false,
    supervised: true,
    childPid: child?.pid || 0,
    close() {
      stopped = true
      try { child?.kill() } catch { /* gone */ }
    },
  }
}

export function remotePortOf(url) {
  try { const u = new URL(url); return Number(u.port) || (u.protocol === 'https:' ? 443 : 80) } catch { return 0 }
}

export function localizeUrl(url, port) {
  const u = new URL(url)
  u.host = '127.0.0.1:' + port
  u.protocol = 'http:'
  return u.toString()
}
