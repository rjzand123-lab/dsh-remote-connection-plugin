// Turns a remote DSH index.html into the `injections` rows the Desktop shell
// applies to its own local document. The Desktop shell keeps its own frontend
// bundle, so the remote entry script and the boot-readiness settle script are
// deliberately dropped: the shell settles readiness itself after these rows.
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { createRequire } from 'node:module'

const TAG_RE = /<script\b([^>]*)>([\s\S]*?)<\/script>|<style\b([^>]*)>([\s\S]*?)<\/style>|<link\b([^>]*?)\/?>/gi
const ASSIGN_RE = /^\s*globalThis\[("(?:[^"\\]|\\.)*")\]\s*=\s*([\s\S]*?);?\s*$/
const BOOT_NAME = '__DSH_BOOT__'

function attr(attrs, name) {
  const m = attrs.match(new RegExp('\\b' + name + '\\s*=\\s*"([^"]*)"', 'i'))
  return m ? m[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"') : ''
}

function isLocalEntry(src) {
  return /^(\.\/)?assets\//.test(src) || /^(\.\/)?vendor-/.test(src)
}

function globalRow(text) {
  const m = text.match(ASSIGN_RE)
  if (!m) return undefined
  try {
    return { kind: 'global', name: JSON.parse(m[1]), value: JSON.parse(m[2]) }
  } catch {
    return undefined
  }
}

// The boot-readiness tail is owned by the Desktop shell, never by the remote page.
function isReadySettle(text) {
  return text.includes('__DSH_BOOT_READY__') && text.includes('resolve')
}

function scriptRow(attrs, text, placement) {
  const src = attr(attrs, 'src')
  if (src) return isLocalEntry(src) ? undefined : { kind: 'script-src', placement: 'head', src }
  if (isReadySettle(text)) return undefined
  return globalRow(text) ?? { kind: 'script', placement, text }
}

function linkRow(attrs) {
  const href = attr(attrs, 'href')
  const rel = attr(attrs, 'rel')
  if (rel !== 'preload' || !href.startsWith('plugins/')) return undefined
  return { kind: 'script-preload', src: href }
}

// Injection rows in document order, with the remote Web entry removed.
//
// Order matters at apply time, not just in the document. The desktop renderer
// walks the rows and `await`s every `script-src` before continuing, and the
// module loader bundle (`dsh-client-modules/client.js`) reads
// `globalThis.__DSH_BOOT__` the moment it executes. In the remote document the
// `<script src>` tag precedes the inline boot assignment, so keeping document
// order made that loader run while `__DSH_BOOT__` was still undefined; it threw,
// the awaited load rejected, and the desktop UI stopped before mounting — the
// half-rendered window users saw. Globals therefore go first.
export function rowsFromIndexHtml(html) {
  const bodyAt = html.search(/<body\b/i)
  const rows = []
  let m
  TAG_RE.lastIndex = 0
  while ((m = TAG_RE.exec(html)) !== null) {
    const inBody = bodyAt !== -1 && m.index > bodyAt
    const row = m[1] !== undefined
      ? scriptRow(m[1], m[2], inBody ? 'body' : 'head')
      : m[3] !== undefined
        ? { kind: 'style', placement: 'head', text: m[4] }
        : linkRow(m[5])
    if (row) rows.push(row)
  }
  return globalsFirst(rows)
}

// Globals must be assigned before any bundle that reads them is loaded.
function globalsFirst(rows) {
  const globals = rows.filter((row) => row.kind === 'global')
  if (!globals.length) return rows
  const rest = rows.filter((row) => row.kind !== 'global')
  return [...globals, ...rest]
}

// The remote build identity carried by its plugin graph.
export function releaseOf(rows) {
  for (const row of rows) {
    if (row.kind === 'global' && row.name === BOOT_NAME) {
      const release = row.value?.release
      if (release && typeof release.version === 'string') return release
    }
  }
  return undefined
}

// Compare dotted prerelease-aware versions: negative when a < b.
function parts(version) {
  const [core, pre] = String(version).split('-')
  const nums = core.split('.').map((n) => Number.parseInt(n, 10) || 0)
  return { nums, pre: pre ?? '' }
}

// Prerelease identifiers compare per semver: numeric ones by value, the rest
// lexically, and a numeric identifier sorts below an alphanumeric one.
function comparePrerelease(a, b) {
  if (a === b) return 0
  if (a === '') return 1
  if (b === '') return -1
  const left = a.split('.')
  const right = b.split('.')
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const one = left[i]
    const two = right[i]
    if (one === undefined) return -1
    if (two === undefined) return 1
    const oneNum = /^\d+$/.test(one)
    const twoNum = /^\d+$/.test(two)
    if (oneNum && twoNum) {
      const diff = Number(one) - Number(two)
      if (diff !== 0) return diff < 0 ? -1 : 1
    } else if (oneNum !== twoNum) {
      return oneNum ? -1 : 1
    } else if (one !== two) {
      return one < two ? -1 : 1
    }
  }
  return 0
}

export function compareVersions(a, b) {
  const left = parts(a)
  const right = parts(b)
  for (let i = 0; i < 3; i++) {
    const diff = (left.nums[i] ?? 0) - (right.nums[i] ?? 0)
    if (diff !== 0) return diff < 0 ? -1 : 1
  }
  return comparePrerelease(left.pre, right.pre)
}

// Local build identity. `DSH_INSTALL_DIR` points inside app.asar, which plain
// filesystem reads cannot see, so fall back to resolving the running package.
function fromDir(dir) {
  if (!dir) return undefined
  try {
    const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    return typeof manifest.version === 'string' ? { version: manifest.version, commit: undefined } : undefined
  } catch {
    return undefined
  }
}

function fromResolve() {
  try {
    const require = createRequire(import.meta.url)
    return fromDir(dirname(require.resolve('@deepseek-ai/dsh/package.json')))
  } catch {
    return undefined
  }
}

// `DSH_INSTALL_DIR` names the package inside app.asar. Electron's patched fs can
// read that, a plain Node cannot, so also try the package's ancestors.
function fromAncestors(dir) {
  let current = dir
  for (let i = 0; i < 5 && current; i++) {
    const hit = fromDir(current)
    if (hit) return hit
    const parent = dirname(current)
    if (parent === current) break
    current = parent
  }
  return undefined
}

export function localRelease(installDir) {
  const version = process.env.DSH_CLIENT_VERSION
  if (version) return { version, commit: process.env.DSH_CLIENT_COMMIT_HASH }
  return fromDir(installDir) ?? fromAncestors(installDir) ?? fromResolve()
}

// Verdict used by the pane and the startup guard.
export function versionVerdict(local, remote) {
  if (!local || !remote) return { state: 'unknown' }
  const diff = compareVersions(remote.version, local.version)
  if (diff === 0) return { state: 'same' }
  if (diff > 0) return { state: 'remote-newer', hint: 'server' }
  return { state: 'remote-older', hint: 'desktop' }
}
