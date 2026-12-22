// Deciding which remote server the tunnel should talk to, and starting one when
// there is nothing to reuse.
//
// Two hard-won rules live here:
//  - a running server whose launch token is gone is a QUESTION, not an error:
//    the caller passes `restart: true` only after the user confirmed;
//  - the pid to stop is the one that OWNS the port, not the first `ps` row. A
//    host can run a `--port 0` instance that owns nothing, and stopping it
//    leaves the real server alive while the relaunch dies on EADDRINUSE.
import { isRunning, launchDsh, stopPid, waitForUrl, waitPortFree, portOwner, findDsh, TOKEN_UNAVAILABLE } from './remote.js'
import { logEvent, errorText } from './log.js'
import { stage, note } from './progress.js'

const remoteOps = { isRunning, waitForUrl, stopPid, launchDsh, waitPortFree, portOwner, findDsh }

export function staleError(pid, port) {
  const where = port ? '（端口 ' + port + '）' : ''
  const error = new Error(TOKEN_UNAVAILABLE + where)
  error.code = 'token-stale'
  if (pid) error.pid = pid
  if (port) error.port = port
  return error
}

// The UI port is fixed so the tunnel and the remote listen on the same, known
// port (the remote signs its session cookie over that authority). Starting on a
// random port worked, but it made the local port unpredictable and silently
// ignored a foreign process already holding 3080: the launch then died on
// EADDRINUSE while the tunnel had been planned for another port.
const DEFAULT_PORT = 3080

function preferredPort() {
  const value = Number(process.env.DSH_REMOTE_PORT)
  return Number.isSafeInteger(value) && value > 0 ? value : DEFAULT_PORT
}

// Refuse to start into a port owned by something we cannot reuse. `isRunning`
// already saw no dsh web process, so any owner here is a foreign program.
export async function chooseLaunchPort(alias, ops = remoteOps) {
  const port = preferredPort()
  if (typeof ops.portOwner !== 'function') return port
  const owner = await ops.portOwner(alias, port)
  if (owner) {
    const error = new Error(
      '远端端口 ' + port + ' 已被进程 ' + owner + ' 占用，' +
      '它不是可复用的 dsh web。请先停止该进程，或用 DSH_REMOTE_PORT 指定另一个端口。',
    )
    error.code = 'port-busy'
    error.port = port
    error.pid = owner
    throw error
  }
  return port
}

export async function ensureUrl(alias, dshPath, options, ops = remoteOps) {
  stage('检查远端 web 进程')
  const running = await ops.isRunning(alias)
  if (!running.running) return launchFresh(alias, dshPath, await chooseLaunchPort(alias, ops), ops)

  note('远端 web 已在运行（pid ' + running.pid + '），复用它的 token')
  stage('读取已运行实例的 token')
  const found = await ops.waitForUrl(alias, '', 3, 800, false, tickOf('复用中'))
  if (found) return { url: found, startedPid: '', existingPid: running.pid, ports: ownedPorts(running) }
  if (options.restart !== true) throw staleError(running.pid, running.port)

  // Prefer the port owner: it is the process whose port the tunnel will use.
  const port = running.port || 0
  stage('确认端口归属', 'port ' + port)
  const owner = port ? await ops.portOwner(alias, port) : ''
  const pid = owner || running.pid
  logEvent('takeover', 'restart-confirmed', { alias, pid, port, psPid: running.pid })

  stage('停止旧实例', 'pid ' + pid)
  const stopped = await ops.stopPid(alias, pid)
  if (!stopped.ok) throw new Error('停止远端进程失败：' + (stopped.error || '未知原因'))
  if (port && !(await ops.waitPortFree(alias, port))) {
    throw new Error('旧进程已停止，但端口 ' + port + ' 仍被占用（可能由面板或其他服务守护）。请先释放该端口再重试。')
  }
  try {
    return await launchFresh(alias, dshPath, port, ops)
  } catch (error) {
    logEvent('takeover', 'relaunch-failed', { alias, pid, error: errorText(error) })
    throw new Error('旧进程已停止，但新实例启动失败：' + error.message + '。请稍后重新点击「接管整个桌面端」重试。')
  }
}
// The polling loop reports into the progress record so the pane can show that
// something is happening: on a cold start the wait IS the whole duration.
function tickOf(label) {
  return (tick) => {
    const seconds = Math.round((tick?.elapsedMs || 0) / 1000)
    if (tick?.line) note(label + '：拿到 URL ' + String(tick.line).slice(0, 80))
    else if (tick?.attempt) note(label + '：第 ' + tick.attempt + ' 次查询，已等 ' + seconds + 's')
  }
}

// `isRunning` already parses the listener table it owns, so the whole set is
// free — no extra ssh round trip, and nothing to update when a plugin is added,
// renamed, or given another port. Ownership is the entire rule: ports belonging
// to ssh/redis/anything else are excluded by construction.
export function ownedPorts(running, exclude) {
  const rows = Array.isArray(running?.rows) ? running.rows : []
  const all = new Set()
  for (const row of rows) for (const p of row.ports || []) if (p > 0) all.add(p)
  if (running?.port) all.add(running.port)
  return [...all].filter((p) => p !== Number(exclude)).sort((a, b) => a - b)
}

async function launchFresh(alias, dshPath, port, ops = remoteOps) {
  // `dshPath` may be omitted on purpose: locating the binary costs a `bash -lc
  // 'command -v dsh'` (~2s on the tested host) and is only needed to START one.
  let bin = dshPath
  if (!bin) {
    stage('查找远端 dsh')
    bin = await ops.findDsh(alias)
    if (!bin) throw new Error('远端没有安装 dsh：' + alias)
  }
  stage('启动远端 dsh web', 'port ' + port)
  const launched = await ops.launchDsh(alias, bin, port)
  if (!launched?.logPath) throw new Error('启动远端 dsh web 失败：没有拿到日志路径')
  // A fatal line in the fresh log fails fast instead of polling a dead process.
  stage('等待 token（远端正在加载插件）', '每 2s 查询一次')
  let url
  try {
    url = await ops.waitForUrl(alias, launched.logPath, 20, 2000, true, tickOf('等待 token'))
  } catch (error) {
    note('等待 token 失败：' + error.message)
    throw error
  }
  if (!url) throw new Error('远端已启动，但没有产生可用的 token URL。请检查 ' + launched.logPath)
  logEvent('takeover', 'launched', { alias, pid: launched.pid, logPath: launched.logPath })
  // A freshly started server owns the ports it just reported; ask once more so
  // the caller forwards the real set rather than the single requested port.
  stage('读取实例端口')
  const after = await ops.isRunning(alias).catch(() => undefined)
  return { url, startedPid: launched.pid, ports: ownedPorts(after) }
}
