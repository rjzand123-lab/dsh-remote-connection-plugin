// Remote-side operations. Every one of them is a single system-ssh command;
// the transport itself lives in ssh.js so the command shapes stay readable.
import { run } from './ssh.js'
import { declaredPort, pickPort, parseListeners, portOwner, waitPortFree } from './ports.js'
import { collectUrls, firstVerified, logFatal, waitForUrl } from './auth-url.js'

export { declaredPort, pickPort, portOwner, waitPortFree, collectUrls, firstVerified, waitForUrl }

// A login shell is tried first so nvm / profile-managed PATHs resolve.
const LOOKUP = [
  "bash -lc 'command -v dsh'",
  "sh -lc 'command -v dsh'",
  'ls -1 "$(npm prefix -g 2>/dev/null)/bin/dsh" 2>/dev/null',
  'ls -1 "$HOME/.local/bin/dsh" "$HOME/.npm-global/bin/dsh" /usr/local/bin/dsh /opt/homebrew/bin/dsh 2>/dev/null',
  'ls -1 "$HOME"/.nvm/versions/node/*/bin/dsh 2>/dev/null',
  'ls -1 /www/server/nodejs/*/bin/dsh 2>/dev/null',
]

function lineHit(out) {
  return String(out).split(/\r?\n/).map((s) => s.trim()).find((s) => s.startsWith('/') && s.endsWith('dsh')) || ''
}

export async function findDsh(alias) {
  // The first command doubles as the connectivity probe: `command -v dsh`
  // exits 1 when dsh is merely absent (normal) but 255 when ssh itself
  // fails, so a non-0/1 exit means the connection failed. One round trip
  // both proves the link and looks for dsh.
  //
  // The probe is retried once. A login shell (`bash -lc`) sources the profile,
  // and on a loaded host — e.g. right after a plugin-heavy `dsh web` was
  // stopped — that can exceed the time budget while sshd itself is perfectly
  // healthy. Reporting "SSH 连接失败: TIMEOUT" and falling back to local mode
  // there is a false negative.
  let first = await run(alias, LOOKUP[0], 30000)
  if (first.code !== 0 && first.code !== 1) {
    await new Promise((r) => setTimeout(r, 800))
    first = await run(alias, LOOKUP[0], 30000)
  }
  if (first.code !== 0 && first.code !== 1) {
    throw new Error('SSH 连接失败: ' + first.out.trim().split(/\r?\n/).slice(-1)[0])
  }
  const hit = lineHit(first.out)
  if (hit) return hit
  for (const cmd of LOOKUP.slice(1)) {
    const found = lineHit((await run(alias, cmd, 20000)).out)
    if (found) return found
  }
  return ''
}

// One-shot probe: prove the link, find dsh, and see whether web is running,
// all in a SINGLE ssh connection (the old probe used two: echo OK + findDsh).
// `|| true` keeps the shell exit code 0 so a normal "dsh missing" run is
// indistinguishable from success; only ssh itself failing (255) stands out.
export const PROBE_CMD = "bash -lc '" +
  "P=$(command -v dsh 2>/dev/null || true); echo \"DSH=$P\"; " +
  "ps -eo pid,args 2>/dev/null | grep \"[d]sh\" | grep -E \" web([ ]|$)\" | head -3" +
  "'"

export function parseProbe(out) {
  const text = String(out || '')
  const dshMatch = /^DSH=(.*)$/m.exec(text)
  const dshPath = dshMatch ? dshMatch[1].trim() : ''
  const pidMatch = /^\s*(\d+)\s/.exec(text.split(/\r?\n/).find((l) => /[d]sh.*\bweb\b/.test(l)) || '')
  return { dshPath, running: Boolean(pidMatch), pid: pidMatch ? pidMatch[1] : '' }
}

export async function installDsh(alias) {
  const pm = await run(alias, "bash -lc 'command -v pnpm || command -v npm'")
  if (pm.code !== 0 || !pm.out.trim()) return { ok: false, error: '远端找不到 npm / pnpm' }
  const cmd = pm.out.includes('pnpm') ? 'pnpm add -g @deepseek-ai/dsh' : 'npm install -g @deepseek-ai/dsh'
  const r = await run(alias, "bash -lc '" + cmd + " 2>&1 | tail -5'", 300000)
  if (r.code !== 0) return { ok: false, error: '安装失败: ' + r.out.trim().slice(-300) }
  const path = await findDsh(alias)
  return path ? { ok: true, dshPath: path, log: r.out.trim() } : { ok: false, error: '安装命令成功但找不到 dsh 可执行文件' }
}

const PS_WEB = "ps -eo pid,args 2>/dev/null | grep '[d]sh' | grep -E ' web([ ]|$)'"

// Process list and listener table in ONE ssh connection. Every extra `run()` is
// another full handshake (~0.4s), and `ss` pads its rows with trailing spaces
// that cost time to transfer, so the payload is trimmed on the remote side and
// the listener table is narrowed to the dsh pids before it crosses the wire.
// The script is single-quoted so the remote shell expands it exactly once.
//
// `sh -c`, deliberately NOT `bash -lc`: this query needs nothing from the login
// profile (`ps`, `ss`, `grep`, `awk`, `sed`, `paste` are all on the default PATH),
// so paying for profile sourcing on every poll buys nothing. Measured on the
// tested host the shell is NOT the bottleneck (0.36s either way, against a 19.3s
// outlier seen once on the very first ssh of a fresh boot) — the change is just
// one less moving part on the hot path.
const RUNNING_QUERY = "sh -c '" +
  'PIDS=$(ps -eo pid,args 2>/dev/null | grep "[d]sh" | grep -E " web([ ]|$)" | awk "{print \\$1}" | paste -sd"|" -); ' +
  'echo "===PS==="; ps -eo pid,args 2>/dev/null | grep "[d]sh" | grep -E " web([ ]|$)" | sed -e "s/[[:space:]]*$//"; ' +
  'echo "===SS==="; if [ -n "$PIDS" ]; then ss -ltnp 2>/dev/null | grep -E "pid=($PIDS)," | sed -e "s/[[:space:]]*$//"; fi' +
  "'"

export function parseRunning(out) {
  const [psPart, ssPart] = String(out || '').split('===SS===')
  const rows = (psPart || '').replace('===PS===', '').split(/\r?\n/)
    .map((s) => s.trim()).filter(Boolean)
    .map((line) => {
      const pid = line.split(/\s+/)[0]
      return { pid, args: line.slice(pid.length).trim() }
    })
  if (!rows.length) return { running: false, pid: '', port: 0, rows: [] }
  const owned = new Map()
  for (const { pid, port } of parseListeners(ssPart || '')) {
    if (!owned.has(pid)) owned.set(pid, [])
    owned.get(pid).push(port)
  }
  for (const row of rows) {
    row.ports = (owned.get(row.pid) || []).sort((a, b) => a - b)
    row.port = pickPort(row.args, row.ports)
  }
  // Prefer a row whose port is known, then one launched with an explicit port.
  const owner = rows.find((x) => x.port) || rows[0]
  return {
    running: true,
    pid: owner.pid,
    port: owner.port || 0,
    rows: rows.map(({ pid, port, ports }) => ({ pid, port, ports })),
  }
}

export async function isRunning(alias) {
  const r = await run(alias, RUNNING_QUERY, 20000)
  const parsed = parseRunning(r.out)
  if (!parsed.running && !r.out.includes('===PS===')) {
    // The combined query failed (older shell without one of the tools); fall
    // back to the plain process check so detection never reports "not running"
    // merely because the listener half broke.
    const fallback = await run(alias, PS_WEB + ' | head -20', 15000)
    return parseRunning(fallback.out)
  }
  return parsed
}

// Launch in the background and report the exact pid ssh started. Never infer
// it from a `ps | head -1`: the host may run other dsh web instances that do
// not belong to us, and a wrong pid would let exit stop somebody else's server.
export function parseLaunch(out) {
  const log = out.match(/LOGFILE=(\S+)/)
  const pid = out.match(/PID=(\d+)/)
  return { logPath: log ? log[1] : '', pid: pid ? pid[1] : '' }
}

// An explicit port keeps the new instance on the port the tunnel expects, and
// turns a still-busy port into an immediate EADDRINUSE instead of a mystery.
export async function launchDsh(alias, dshPath, port) {
  const portArg = Number(port) > 0 ? ' --port ' + Number(port) : ''
  const cmd = "bash -lc 'mkdir -p \"$HOME/.dsh/logs\"; LOG=\"$HOME/.dsh/logs/remote-web-$(date +%s).log\"; nohup " +
    JSON.stringify(dshPath) + ' web --no-open' + portArg + ' > "$LOG" 2>&1 & echo "LOGFILE=$LOG PID=$!"\''
  const r = await run(alias, cmd, 20000)
  return parseLaunch(r.out)
}

// Stop one process this plugin started. Refuses a pid that is not a dsh web
// process, so a stale pid can never take down an unrelated program.
//
// The wait for the process to actually die runs ON THE REMOTE SIDE in a single
// round trip. Polling from here cost ~350ms of ssh handshake per attempt (ten
// attempts, ~3.6s of pure transport) to learn something one shell loop can
// report once.
export async function stopPid(alias, pid) {
  if (!/^\d+$/.test(String(pid))) return { ok: false, error: '无效 pid' }
  const check = await run(alias, 'ps -p ' + pid + ' -o args= 2>/dev/null', 15000)
  const args = check.out.trim()
  if (!args) return { ok: true, stopped: false, reason: 'already-gone' }
  if (!/dsh/.test(args) || !/(^|\s)web(\s|$)/.test(args)) {
    return { ok: false, error: '拒绝停止：该 pid 不是 dsh web 进程' }
  }
  // TERM, wait up to 5s, then KILL, wait again, and report. Each statement
  // sits on its own line: a '; ' join turned "while ...; do" into "do;",
  // which is a bash syntax error and left the process untouched.
  // `forced` and the final liveness check both happen remotely, in the same
  // ssh round trip.
  const script = [
    'kill ' + pid + ' 2>/dev/null || true',
    'n=0',
    'while ps -p ' + pid + ' >/dev/null 2>&1; do',
    '  n=$((n+1))',
    '  if [ "$n" -ge 25 ]; then break; fi',
    '  sleep 0.2',
    'done',
    'if ! ps -p ' + pid + ' >/dev/null 2>&1; then',
    '  echo GONE',
    '  exit 0',
    'fi',
    'kill -9 ' + pid + ' 2>/dev/null || true',
    'n=0',
    'while ps -p ' + pid + ' >/dev/null 2>&1; do',
    '  n=$((n+1))',
    '  if [ "$n" -ge 25 ]; then break; fi',
    '  sleep 0.2',
    'done',
    'if ps -p ' + pid + ' >/dev/null 2>&1; then',
    '  echo STUCK',
    '  exit 1',
    'fi',
    'echo FORCED',
    'exit 0',
  ].join('\n')
  const result = await run(alias, script, 30000)
  // Only an exit code 0 with a marker on a line of its own counts: a syntax
  // error echoes the script text (which mentions GONE/FORCED) on stderr with
  // exit 2, and must never be mistaken for a successful stop.
  const lines = String(result.out || '').split(/\r?\n/).map((s) => s.trim())
  const marker = (name) => lines.includes(name)
  if (result.code === 0 && marker('FORCED')) return { ok: true, stopped: true, forced: true }
  if (result.code === 0 && marker('GONE')) return { ok: true, stopped: true }
  // No accepted marker: the shell died, the script failed, or the process
  // survived kill -9. Ask once, plainly, whether the pid is still there.
  const alive = await run(alias, 'ps -p ' + pid + ' -o pid= 2>/dev/null', 15000)
  if (!alive.out.trim()) return { ok: true, stopped: true }
  return { ok: false, error: '进程 ' + pid + ' 仍然存活（可能有守护进程在拉起它）' }
}

// Why a running server may still refuse every token: the launch token is random
// per process and only ever printed once, so a server whose output went to a
// place we cannot read (another user's terminal, a panel, a rotated file) has no
// recoverable token at all. The console log and launch logs are both scanned
// first, so this only fires after a real miss.
export const TOKEN_UNAVAILABLE =
  '远端 dsh web 正在运行，但它的一次性启动 token 在可读的日志里找不到（token 只存在进程内存里，只打印一次）。' +
  '需要停止并重启该进程才能接管；若它属于其他用户或由面板守护，请先联系进程所有者。'

// Stop whichever dsh web is serving this alias, no matter who launched it.
//
// The normal exit path only stops a process this launch started, because a
// takeover must not kill a server it merely borrowed. The exit control is the
// explicit exception: the user pressed a button that says "stop the remote
// server", and leaving it running silently is exactly the bug that made a
// plugin update on the server never take effect. The pid is re-discovered here
// rather than reused from memory (a saved pid may be stale), and stopPid still
// refuses anything that is not a dsh web process.
export async function stopRemoteWeb(alias, port) {
  const running = await isRunning(alias)
  if (!running.running) return { ok: true, stopped: false, reason: 'already-gone' }
  const pid = pickWebPid(running, port)
  if (!pid) return { ok: true, stopped: false, reason: 'no-pid' }
  const result = await stopPid(alias, pid)
  return { ...result, pid }
}

// Which pid the exit control should stop: the one serving the port the tunnel
// points at, else any dsh web that owns a listener, else the first row. Kept pure
// so the choice is testable without a host.
export function pickWebPid(running, port) {
  const wanted = Number(port) > 0 ? Number(port) : 0
  const rows = (running && running.rows) || []
  const row = (wanted && rows.find((r) => r.port === wanted || (r.ports || []).includes(wanted))) ||
    rows.find((r) => r.port) || rows[0]
  return (row && row.pid) || (running && running.pid) || ''
}
