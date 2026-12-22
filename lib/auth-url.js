// Finding the auth URL a running `dsh web` printed, and proving it still works.
//
// Two latency facts drive this module's shape:
//  - every `run()` is a fresh ssh connection (~0.4s), so candidates are verified
//    in ONE batched command instead of one connection per URL;
//  - `curl` against an unreachable address burns the whole timeout, so only
//    loopback candidates are attempted.
import { run } from './ssh.js'

const URL_RE = /https?:\/\/[^\s"'<>]+\?token=[^\s"'<>]+/
const GREP_URL = "grep -aoE 'https?://[^ ]+\\?token=[^ ]+'"
const LOOPBACK_RE = /^https?:\/\/(127\.0\.0\.1|localhost)[:/]/

// Where a running server's printed URL can live. `dsh web` started from a
// terminal writes to $HOME/.dsh/web-console.log, while a nohup launch writes to
// logs/remote-web-*.log. Scanning only the latter made a perfectly reusable
// server look like it had lost its token, which is what caused a needless stop.
const CONSOLE_LOG = '"$HOME/.dsh/web-console.log"'
export const SCAN_ALL =
  'for f in ' + CONSOLE_LOG + ' $(ls -t "$HOME/.dsh/logs"/*.log 2>/dev/null | head -8); do ' +
  '[ -f "$f" ] || continue; ' + GREP_URL + ' "$f" 2>/dev/null | tail -4; done'

// Candidate auth URLs, console log first (it belongs to the live server), then
// newest launch logs. A stale token from an old log is common, so every
// candidate is verified on the remote before it reaches the pane.
export async function collectUrls(alias, logPath) {
  const cmd = logPath
    ? GREP_URL + ' ' + JSON.stringify(logPath) + ' 2>/dev/null | tail -20'
    : SCAN_ALL
  const r = await run(alias, cmd, 20000)
  const seen = new Set()
  const urls = []
  for (const line of r.out.split(/\r?\n/)) {
    const m = line.match(URL_RE)
    if (m && !seen.has(m[0])) { seen.add(m[0]); urls.push(m[0]) }
  }
  return urls.filter((u) => LOOPBACK_RE.test(u)).concat(urls.filter((u) => !LOOPBACK_RE.test(u)))
}

// Verify with a fresh, per-process cookie jar. Reusing a saved jar lets a stale
// token pass on an existing session cookie, which then fails later when the
// shell authenticates without that jar (401 and no restart button).
export async function verifyUrl(alias, url) {
  const cmd = 'JAR="$HOME/.dsh/.rc-verify-$$"; rm -f "$JAR"; ' +
    'curl -s -L -c "$JAR" -b "$JAR" -o /dev/null -m 3 -w \'%{http_code}\' ' +
    JSON.stringify(url) + ' 2>/dev/null; rm -f "$JAR"'
  const r = await run(alias, cmd, 8000)
  return r.out.replace(/\D/g, '').slice(-3)
}

// The first candidate that answers 200, checked in one ssh connection.
//
// A log can also hold the LAN URL (http://192.168.x.x:3080/?token=…), which the
// remote cannot reach from inside itself; those were burning the full timeout
// and made the same input look randomly successful.
export async function firstVerified(alias, urls) {
  const loopback = urls.filter((url) => LOOPBACK_RE.test(url))
  if (!loopback.length) return ''
  // Two attempts: the first `curl` against a just-idle server can miss while it
  // warms up, which showed up as "works on the second try" flakiness.
  for (let attempt = 0; attempt < 2; attempt++) {
    const lines = loopback.map((url, index) => {
      // The jar name must be unique per candidate AND per attempt: `$$` is the
      // remote shell's pid, which is identical for every command in one script.
      const jar = '"$HOME/.dsh/.rc-v-' + attempt + '-' + index + '"'
      return 'rm -f ' + jar + '; printf "' + index + ' "; ' +
        'curl -s -L -c ' + jar + ' -b ' + jar + ' -o /dev/null -m 3 -w \'%{http_code}\' ' +
        JSON.stringify(url) + ' 2>/dev/null; echo; rm -f ' + jar
    })
    const r = await run(alias, lines.join('\n'), 6000 + loopback.length * 3000)
    const hit = r.out.split(/\r?\n/)
      .map((line) => /^\s*(\d+)\s+(\d{3})\s*$/.exec(line))
      .filter(Boolean)
      .find((m) => m[2] === '200')
    if (hit) return loopback[Number(hit[1])] || ''
    if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 400))
  }
  return ''
}

const FATAL_RE = /EADDRINUSE|startup failed|Cannot find module|EACCES|command not found/i

export async function logFatal(alias, logPath) {
  if (!logPath) return ''
  const r = await run(alias, 'grep -aiE ' + JSON.stringify(FATAL_RE.source) + ' ' + JSON.stringify(logPath) + ' 2>/dev/null | tail -3', 15000)
  return r.out.trim().split(/\r?\n/).filter(Boolean).slice(-1)[0] || ''
}

// One round trip per poll instead of two. The launch path knows its log file, so
// the token grep and the fatal grep can ride in the same ssh command; both used
// to be separate `run()`s, and on a host that takes ~350ms per handshake that was
// ~700ms of pure transport in every 2.4s cycle. `===FATAL===` keeps the two
// halves apart without parsing anything clever.
export async function scanLaunchLog(alias, logPath, runner = run) {
  const file = JSON.stringify(logPath)
  const cmd = GREP_URL + ' ' + file + ' 2>/dev/null | tail -4; ' +
    'echo "===FATAL==="; ' +
    'grep -aiE ' + JSON.stringify(FATAL_RE.source) + ' ' + file + ' 2>/dev/null | tail -2'
  const r = await runner(alias, cmd, 20000)
  const [urlsPart, fatalPart] = String(r.out || '').split('===FATAL===')
  const urls = []
  const seen = new Set()
  for (const line of (urlsPart || '').split(/\r?\n/)) {
    const m = line.match(URL_RE)
    if (m && !seen.has(m[0])) { seen.add(m[0]); urls.push(m[0]) }
  }
  const loopback = urls.filter((u) => LOOPBACK_RE.test(u))
  const fatal = (fatalPart || '').trim().split(/\r?\n/).filter(Boolean).slice(-1)[0] || ''
  return { urls: loopback, fatal }
}

// Only a URL whose token actually authenticated is returned. An unverifiable
// candidate is never accepted: the launch token lives only in the process
// memory, so a stale log line can never be repaired later.
//
// `onTick({ attempt, elapsedMs, line })` exists so the caller can show what the
// wait is doing: a cold start spends its time inside the remote `dsh web` loading
// plugins, and from the outside that is indistinguishable from a hang unless the
// poll itself is visible.
export async function waitForUrl(alias, logPath, tries = 12, waitMs = 2000, abortOnFatal = false, onTick) {
  const started = Date.now()
  let delay = waitMs
  for (let i = 0; i < tries; i++) {
    if (typeof onTick === 'function') {
      try { onTick({ attempt: i + 1, tries, elapsedMs: Date.now() - started, line: '' }) } catch { /* caller's problem */ }
    }
    const found = logPath
      // Launch path: one round trip carries both halves.
      ? await (async () => {
        const scan = await scanLaunchLog(alias, logPath)
        if (abortOnFatal && scan.fatal) throw new Error('远端启动日志报告失败：' + scan.fatal)
        if (!scan.urls.length) return ''
        return firstVerified(alias, scan.urls)
      })()
      : await (async () => {
        const foundViaScan = await firstVerified(alias, await collectUrls(alias, logPath))
        if (foundViaScan) return foundViaScan
        if (abortOnFatal) {
          const fatal = await logFatal(alias, logPath)
          if (fatal) throw new Error('远端启动日志报告失败：' + fatal)
        }
        return ''
      })()
    if (found) {
      if (typeof onTick === 'function') {
        try { onTick({ attempt: i + 1, tries, elapsedMs: Date.now() - started, line: found }) } catch { /* ignore */ }
      }
      return found
    }
    if (i < tries - 1) {
      await new Promise((r) => setTimeout(r, delay))
      // Adaptive: start eager (a warm server answers at once) and back off, so a
      // 35-second cold boot costs a handful of polls instead of forty-five.
      delay = Math.min(Math.round(delay * 1.8), 2500)
    }
  }
  return ''
}
