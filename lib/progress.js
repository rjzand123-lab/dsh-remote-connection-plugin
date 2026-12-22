// A staged, timed record of the takeover, for two readers:
//
//  - the pane, while the user is connecting from the local UI (it polls
//    `progress` through the control API and paints the stages live);
//  - the in-window status chip, AFTER a boot takeover. That path is the slow one
//    and the window does not exist while it runs — the shell only creates it once
//    `ready` arrives, and `ready` waits for this plugin — so nothing can be
//    painted during the wait. What can be done is to record it and show the
//    breakdown the moment the window appears.
//
// Every stage is closed with its real duration and mirrored into the JSONL log
// (scope `progress`), so a "it felt like a minute" report can be answered with
// numbers instead of impressions.
import { logEvent } from './log.js'

const STAGE_CAP = 60
const LINE_CAP = 120

let run = null

function blank(label) {
  return { label: label || '', startedAt: Date.now(), stages: [], lines: [], extra: {}, open: null, finishedAt: 0 }
}

export function beginRun(label, extra = {}) {
  run = blank(label)
  run.extra = extra || {}
  return snapshot()
}

function ensure() {
  if (!run) beginRun('')
  return run
}

// Close the stage that is still open (if any) and open a new one.
export function stage(name, detail) {
  const state = ensure()
  const at = Date.now()
  if (state.open) {
    state.open.ms = at - state.open.at
    state.open.at = undefined
    logEventQuiet('stage', { name: state.open.name, ms: state.open.ms, detail: state.open.detail })
  }
  if (state.stages.length >= STAGE_CAP) state.stages.shift()
  state.open = { name: String(name), detail: detail || '', at }
  state.stages.push(state.open)
  return snapshot()
}

// Free-form line (a poll tick, a remote log line): shown under the stages.
export function note(line) {
  const state = ensure()
  const text = String(line || '').trim()
  if (!text) return snapshot()
  state.lines.push(text.slice(0, 240))
  if (state.lines.length > LINE_CAP) state.lines.splice(0, state.lines.length - LINE_CAP)
  return snapshot()
}

// Close the run. `ok` is only for the record; the caller owns the real decision.
export function finish(ok, detail) {
  const state = run
  if (!state || state.finishedAt) return snapshot()
  const at = Date.now()
  if (state.open) {
    state.open.ms = at - state.open.at
    state.open.at = undefined
    logEventQuiet('stage', { name: state.open.name, ms: state.open.ms, detail: state.open.detail })
    state.open = null
  }
  state.finishedAt = at
  logEventQuiet('finish', { label: state.label, ms: at - state.startedAt, ok: ok !== false, detail: detail || '' })
  return snapshot()
}

function logEventQuiet(event, fields) {
  try { logEvent('progress', event, fields) } catch { /* logging never breaks a run */ }
}

export function snapshot() {
  if (!run) return { label: '', startedAt: 0, elapsedMs: 0, running: false, stages: [], lines: [], extra: {} }
  const end = run.finishedAt || Date.now()
  return {
    label: run.label,
    startedAt: run.startedAt,
    elapsedMs: Math.max(0, end - run.startedAt),
    running: !run.finishedAt,
    stages: run.stages.map((s) => ({ name: s.name, detail: s.detail, ms: typeof s.ms === 'number' ? s.ms : Math.max(0, Date.now() - s.at) })),
    lines: run.lines.slice(-40),
    extra: run.extra,
  }
}

export function reset() {
  run = null
}

// Test seam: the module is process-wide singleton state, and a test that wants a
// clean run must be able to say so.
export function currentRun() {
  return run
}