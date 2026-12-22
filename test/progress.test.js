import test from 'node:test'
import assert from 'node:assert/strict'
import { beginRun, stage, note, finish, snapshot, reset, currentRun } from '../lib/progress.js'
import { renderExitScript } from '../lib/exit-overlay.js'

test('a stage closes with the time it actually took', async () => {
  reset()
  beginRun('接管 root@example')
  stage('查找远端 dsh')
  await new Promise((r) => setTimeout(r, 30))
  stage('建立 SSH 隧道')
  const open = snapshot().stages
  assert.equal(open.length, 2)
  assert.equal(open[0].name, '查找远端 dsh')
  // The first stage is closed, the second is still open and measured so far.
  assert.ok(open[0].ms >= 25, 'closed stage keeps its own duration, got ' + open[0].ms)
  assert.ok(open[1].ms < open[0].ms)
  assert.equal(snapshot().running, true)
})

test('finish stops the clock and keeps the total', async () => {
  reset()
  beginRun('接管 root@example')
  stage('自检')
  await new Promise((r) => setTimeout(r, 20))
  finish(true, 'ready')
  const done = snapshot()
  assert.equal(done.running, false)
  assert.ok(done.elapsedMs >= 20)
  assert.ok(done.stages[0].ms >= 15)
  // A second finish must not move the numbers or count again.
  const again = finish(false, 'late')
  assert.equal(again.elapsedMs, done.elapsedMs)
  assert.equal(again.running, false)
})

test('notes are trimmed, capped and readable', () => {
  reset()
  beginRun('接管 x')
  for (let i = 0; i < 200; i++) note('第 ' + i + ' 次查询')
  const lines = snapshot().lines
  assert.ok(lines.length <= 40, 'only the tail is kept, got ' + lines.length)
  assert.equal(lines[lines.length - 1], '第 199 次查询')
  note('   ')
  assert.equal(snapshot().lines.length, lines.length)
})

test('the snapshot is JSON-safe for the control API', () => {
  reset()
  beginRun('接管 x', { alias: 'root@example' })
  stage('等待 token', '每 2s 查询一次')
  const snap = snapshot()
  assert.deepEqual(JSON.parse(JSON.stringify(snap)), snap)
  assert.equal(snap.extra.alias, 'root@example')
  assert.equal(snap.stages[0].detail, '每 2s 查询一次')
})

test('an empty module state reads as an empty run instead of throwing', () => {
  reset()
  assert.equal(currentRun(), null)
  const snap = snapshot()
  assert.deepEqual(snap.stages, [])
  assert.equal(snap.running, false)
})

test('the injected chip can read the numbers it reports', () => {
  const script = renderExitScript({ label: '退出', api: '/remote-dsh/api' })
  assert.ok(script.includes("dsh-remote-timing"), 'the chip is mounted')
  assert.ok(script.includes("send('progress'"), 'the chip reads the recorded run')
  assert.ok(script.includes("send('takeover-state'"), 'and the boot self-check with it')
  // It must stay a same-origin relative call, like the exit control.
  assert.ok(!/http:\/\/127\.0\.0\.1/.test(script))
})