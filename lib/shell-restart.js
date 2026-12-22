// Restart the desktop shell so it re-reads the Host at startup.
//
// The shell learns its URL and injections exactly ONCE, from the Host's `ready`
// IPC message, and caches them in its own process. Substituting them later only
// affects new documents, not the window already open — so a takeover needs a
// fresh shell process to actually apply.
//
// The shell exposes no restart IPC: of the 44 channels it registers, none is
// `restart`/`relaunch`, and `app.relaunch()` is reachable only from its
// developer menu and crash recovery. A plugin therefore cannot ask it politely.
// It CAN relaunch the executable itself, which is what this module does — but
// only after the old process is gone, because Electron's single-instance lock
// turns an early second copy into an argv hand-off that immediately exits.
//
// The user accepts the cost: local and remote are mutually exclusive, so the
// local window has to go away anyway when a takeover begins.
import { execFile } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { logEvent } from './log.js'

function powershell(script) {
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true }, (error, stdout) => {
      resolve(error ? '' : String(stdout || ''))
    })
  })
}

// Only the top-level shell process may be stopped. Electron's helpers share the
// same image name, so the target is found by parentage, never by name alone.
//
// Statements are newline-separated on purpose: `-Command` with `;` between an
// assignment and the next statement is parsed as one expression, which silently
// produced an empty result instead of an error.
const LIST = [
  "$ErrorActionPreference='SilentlyContinue'",
  'Get-CimInstance Win32_Process |',
  " Where-Object { $_.ExecutablePath -like '*DeepSeek Harness.exe' } |",
  ' Select-Object ProcessId,ParentProcessId,ExecutablePath |',
  ' ConvertTo-Json -Compress',
].join('\n')

async function listShellProcesses() {
  const out = await powershell(LIST)
  if (!out.trim()) return []
  try {
    const parsed = JSON.parse(out.trim())
    return Array.isArray(parsed) ? parsed : [parsed]
  } catch {
    return []
  }
}

// The shell's main process is the one whose parent is NOT another shell process;
// every renderer/GPU/utility helper hangs off it.
export function pickMainProcess(processes) {
  const rows = (Array.isArray(processes) ? processes : []).filter((p) => p && Number(p.ProcessId) > 0)
  if (!rows.length) return undefined
  const ids = new Set(rows.map((p) => Number(p.ProcessId)))
  const roots = rows.filter((p) => !ids.has(Number(p.ParentProcessId)))
  return roots.length ? roots[0] : rows[0]
}

// Relaunch shape. The replacement must start only AFTER the old process is gone:
// Electron's single-instance lock means a second copy launched while the first is
// still alive finds the lock held, forwards its argv to the running instance and
// exits. Starting the replacement first and then killing the old one — the
// previous order — therefore left NOTHING running, which is exactly the "退出正常
// 但不能自动重开，只能手动打开" symptom.
//
// So the launch is delegated to a detached watcher: it waits for the old pid to
// disappear (bounded, so a failed stop cannot leave the desktop unopened), then
// starts the executable. The watcher is detached and unref'd, so it outlives the
// process that spawned it.
export function watcherScript(exe, pid, waitSeconds = 25) {
  const quoted = "'" + String(exe).replace(/'/g, "''") + "'"
  return [
    `$deadline = (Get-Date).AddSeconds(${Number(waitSeconds)})`,
    `while ((Get-Process -Id ${Number(pid)} -ErrorAction SilentlyContinue) -and ((Get-Date) -lt $deadline)) { Start-Sleep -Milliseconds 150 }`,
    // A short settle keeps the new instance from racing the old one's teardown.
    'Start-Sleep -Milliseconds 400',
    `Start-Process -FilePath ${quoted}`,
  ].join('\n')
}

// Relaunch shape, take two: the watcher cannot be our child.
//
// A detached powershell spawned from the plugin never fired in practice: the
// shell's process tree is torn down with it, so the watcher died before the old
// pid disappeared and nothing came back. So the wait-and-launch is written as a
// VBScript and handed to `explorer.exe`, which runs it under wscript — a process
// owned by Explorer, outside this tree, with no console window of its own.
export function relaunchScript(exe, pid, waitSeconds = 25) {
  const scriptPath = 'WScript.ScriptFullName'
  const vbsString = (value) => '"' + String(value).replace(/"/g, '""') + '"'
  return [
    'On Error Resume Next',
    `exe = ${vbsString(exe)}`,
    `targetPid = ${Number(pid)}`,
    `waitMs = ${Number(waitSeconds) * 1000}`,
    'Set wmi = GetObject("winmgmts:\\\\.\\root\\cimv2")',
    'For i = 0 To Int(waitMs / 200)',
    '  If wmi.ExecQuery("SELECT ProcessId FROM Win32_Process WHERE ProcessId = " & targetPid).Count = 0 Then Exit For',
    '  WScript.Sleep 200',
    'Next',
    'WScript.Sleep 400',
    'Set sh = CreateObject("WScript.Shell")',
    'sh.Run """" & exe & """", 1, False',
    // Leave no litter: the helper deletes itself once the shell is up.
    `sh.Run "cmd /c del /q """ & ${scriptPath} & """", 0, False`,
  ].join('\r\n')
}

function armRelaunch(exe, pid) {
  return new Promise((resolve) => {
    let file
    try {
      file = join(tmpdir(), `dsh-remote-relaunch-${Number(pid)}.vbs`)
      writeFileSync(file, relaunchScript(exe, pid), 'utf8')
    } catch (error) {
      resolve({ ok: false, error: error?.message ? String(error.message) : String(error) })
      return
    }
    try {
      // Explorer is the launcher on purpose: it is not our descendant, so the
      // watcher survives the shell being stopped.
      execFile('explorer.exe', [file], { windowsHide: true }, () => {})
      resolve({ ok: true, file })
    } catch (error) {
      resolve({ ok: false, error: error?.message ? String(error.message) : String(error) })
    }
  })
}

// Read-only: report which process a restart would target, so the pane can show
// it and a diagnostic can confirm detection without stopping anything.
export async function shellExecutable() {
  const main = pickMainProcess(await listShellProcesses())
  if (!main?.ExecutablePath) return undefined
  return { exe: String(main.ExecutablePath), pid: Number(main.ProcessId) }
}

export async function restartShell(options = {}) {
  const main = pickMainProcess(await listShellProcesses())
  if (!main?.ExecutablePath) {
    logEvent('shell', 'restart-unavailable', { found: 0 })
    return { ok: false, reason: 'no-shell-process' }
  }
  const exe = String(main.ExecutablePath)
  const pid = Number(main.ProcessId)
  // Arm the watcher FIRST: it is what guarantees a window comes back once the old
  // process exits. It does not launch anything until that happens, so there is no
  // single-instance race the way there was when the exe was started immediately.
  const armed = await armRelaunch(exe, pid)
  if (!armed.ok) {
    logEvent('shell', 'restart-launch-failed', { exe, error: armed.error })
    return { ok: false, reason: 'launch-failed', error: armed.error }
  }
  logEvent('shell', 'restart-armed', { exe, pid })
  if (options.stopOld === false) return { ok: true, exe, pid, stopped: false }
  // This process is the shell we are about to stop, so the HTTP response has to
  // leave first. 250ms is enough for a loopback write to flush and short enough
  // that the window never looks stuck.
  setTimeout(() => {
    powershell(`Stop-Process -Id ${pid} -Force -ErrorAction SilentlyContinue`).then(() => {
      logEvent('shell', 'restart-stopped-old', { pid })
    })
  }, 250)
  return { ok: true, exe, pid, stopped: 'pending' }
}
