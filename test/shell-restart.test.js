// The shell must be relaunched as a whole process, and only its MAIN process may
// be stopped.
//
// Electron runs one main process plus renderer/GPU/utility helpers that all share
// the same image name, so picking "the first DeepSeek Harness.exe" would kill a
// helper and leave the app half-alive. The main process is the one whose parent
// is not itself a shell process.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { pickMainProcess, watcherScript } from '../lib/shell-restart.js'

const EXE = 'E:\\dsh\\DeepSeek Harness.exe'

test('picks the process whose parent is outside the shell tree', () => {
  const tree = [
    { ProcessId: 100, ParentProcessId: 9, ExecutablePath: EXE },
    { ProcessId: 101, ParentProcessId: 100, ExecutablePath: EXE },
    { ProcessId: 102, ParentProcessId: 100, ExecutablePath: EXE },
    { ProcessId: 103, ParentProcessId: 102, ExecutablePath: EXE },
  ]
  assert.equal(pickMainProcess(tree).ProcessId, 100)
})

test('a helper listed first does not win', () => {
  const tree = [
    { ProcessId: 103, ParentProcessId: 102, ExecutablePath: EXE },
    { ProcessId: 100, ParentProcessId: 9, ExecutablePath: EXE },
    { ProcessId: 102, ParentProcessId: 100, ExecutablePath: EXE },
  ]
  assert.equal(pickMainProcess(tree).ProcessId, 100)
})

test('a single process is its own main process', () => {
  assert.equal(pickMainProcess([{ ProcessId: 5, ParentProcessId: 1 }]).ProcessId, 5)
})

test('an empty or malformed list yields no target instead of throwing', () => {
  assert.equal(pickMainProcess([]), undefined)
  assert.equal(pickMainProcess(undefined), undefined)
  assert.equal(pickMainProcess([null, {}]), undefined)
  assert.equal(pickMainProcess([{ ProcessId: 0 }]), undefined)
})

test('a cycle still returns a process rather than looping forever', () => {
  const cycle = [
    { ProcessId: 1, ParentProcessId: 2 },
    { ProcessId: 2, ParentProcessId: 1 },
  ]
  assert.ok(pickMainProcess(cycle))
})

// Regression: the process-list script joined its statements with '; '. PowerShell
// parses `$x='y'; Get-CimInstance ...` under -Command as ONE expression, so the
// query silently returned nothing and detection reported "no shell process"
// instead of failing loudly. Statements must be newline-separated.
test('the process query separates statements with newlines', () => {
  const source = readFileSync(new URL('../lib/shell-restart.js', import.meta.url), 'utf8')
  assert.ok(source.includes("].join('\\n')"), 'LIST must join with newlines, not semicolons')
  assert.equal(source.includes("].join('; ')"), false)
})

// Regression: the replacement used to be started BEFORE the old shell was
// stopped. Electron's single-instance lock makes that second copy hand its argv to
// the running instance and exit, so killing the old one left no window at all —
// "退出正常，但不能自动重开". The relaunch must wait for the old pid to disappear.
test('the relaunch watcher waits for the old process, then starts the exe', () => {
  const script = watcherScript('E:\\dsh\\DeepSeek Harness.exe', 4242)
  assert.match(script, /Get-Process -Id 4242/, 'waits on the process being stopped')
  assert.match(script, /AddSeconds\(25\)/, 'the wait is bounded so a failed stop cannot leave the desktop closed')
  const waitAt = script.indexOf('while (')
  const startAt = script.indexOf('Start-Process')
  assert.ok(waitAt >= 0 && startAt > waitAt, 'the exe starts only after the wait loop')
  assert.ok(script.includes("'E:\\dsh\\DeepSeek Harness.exe'"), 'the exe path stays one quoted literal')
})

test('a quote in the exe path cannot break the generated script', () => {
  const script = watcherScript("C:\\it's\\app.exe", 7)
  assert.ok(script.includes("'C:\\it''s\\app.exe'"), 'single quotes are doubled for PowerShell')
})
