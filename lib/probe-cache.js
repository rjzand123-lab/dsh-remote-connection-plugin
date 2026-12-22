// Short-lived cache for successful takeover probes.
//
// A probe costs several ssh round trips (log scan, batched token verify, tunnel
// open, cookie exchange) and measured 2s warm / 20s cold. Opening the pane and
// then clicking apply paid that cost twice for an unchanged answer, so a
// successful result is reused for a minute. Failures are never cached: a stale
// token or a stopped server must be re-checked on the next attempt.
const TTL_MS = 60000
const entries = new Map()
// Injectable clock so the expiry rule is testable without waiting a minute.
let now = () => Date.now()

export function setClock(fn) {
  now = fn || (() => Date.now())
}

export function getProbe(alias) {
  const hit = entries.get(alias)
  if (!hit) return undefined
  if (now() - hit.at > TTL_MS) {
    entries.delete(alias)
    return undefined
  }
  return hit.value
}

export function setProbe(alias, value) {
  entries.set(alias, { at: now(), value })
}

export function dropProbe(alias) {
  entries.delete(alias)
}

export function clearProbes() {
  entries.clear()
}
