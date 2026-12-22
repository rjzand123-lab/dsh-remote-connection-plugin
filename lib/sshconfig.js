import { readFileSync, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, dirname, isAbsolute } from 'node:path'

const KEY_ALIASES = { hostname: 'hostName', port: 'port', user: 'user', identityfile: 'identityFile', proxyjump: 'proxyJump' }

export function defaultConfigPath() { return join(homedir(), '.ssh', 'config') }

function expandHome(p) {
  if (!p) return p
  if (p === '~') return homedir()
  if (p.startsWith('~/') || p.startsWith('~\\')) return join(homedir(), p.slice(2))
  return p
}

function newBlock(pattern) {
  const names = String(pattern).split(/\s+/).filter((n) => n && !/[*?!]/.test(n))
  if (!names.length) return null
  return { alias: names[0], aliases: names, hostName: '', port: 22, user: '', identityFile: '', proxyJump: '' }
}

function applyField(block, key, value) {
  const field = KEY_ALIASES[key]
  if (!field) return
  if (field === 'port') block.port = Number.parseInt(value, 10) || 22
  else block[field] = value
}

// Parse an OpenSSH client config. One entry per concrete Host name; wildcard blocks are skipped.
export function parseSshConfig(text) {
  const hosts = []
  let cur = null
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.replace(/(^|\s)#.*$/, '').trim()
    if (!line) continue
    const m = line.match(/^(\S+?)(?:\s*=\s*|\s+)(.+)$/)
    if (!m) continue
    const key = m[1].toLowerCase()
    const value = m[2].trim().replace(/^"(.*)"$/, '$1')
    if (key === 'host') { cur = newBlock(value); if (cur) hosts.push(cur) }
    else if (key === 'match') cur = null
    else if (key === 'include' && cur === null) hosts.push({ include: value })
    else if (cur) applyField(cur, key, value)
  }
  return hosts
}

function readIncludes(entry, dir, depth) {
  if (depth > 3) return []
  const pattern = expandHome(entry.include)
  const base = isAbsolute(pattern) ? pattern : join(dir, pattern)
  if (!existsSync(base)) return []
  try { return loadFile(base, depth + 1) } catch { return [] }
}

function loadFile(path, depth) {
  const entries = parseSshConfig(readFileSync(path, 'utf8'))
  const out = []
  for (const entry of entries) {
    if (entry.include) out.push(...readIncludes(entry, dirname(path), depth))
    else out.push(entry)
  }
  return out
}

// Every concrete host from ~/.ssh/config plus Included files, de-duplicated by alias.
export function loadSshHosts(configPath = defaultConfigPath()) {
  if (!existsSync(configPath)) return []
  const seen = new Set()
  return loadFile(configPath, 0)
    .map((h) => ({ ...h, host: h.hostName || h.alias, identityFile: expandHome(h.identityFile) }))
    .filter((h) => { if (seen.has(h.alias)) return false; seen.add(h.alias); return true })
}
