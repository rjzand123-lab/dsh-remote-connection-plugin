// The official remote-connection surfaces, expressed as pure URL math.
//
// A local `dsh web` carries the official remote-connection plugin
// (`@deepseek-ai/dsh-client-remote-connection`), so the pane can offer its
// login link and its settings page through the same tunnel. Both are derived
// from the url start() already stored, which is why this module imports
// nothing: URL is a platform global on both sides (Host and browser).
//
//  - login link: the token-carrying URL itself, exactly the official `loginUrl`
//    semantics. It is the value a second client would paste to log in.
//  - entry: the same origin and the same token, but the ROOT path. The official
//    settings route is not knowable from here — it lives inside the remote's
//    compressed client bundle — so the pane navigates to the app home and the
//    user opens 设置 → 远程连接 inside it. `route` stays a parameter for the day
//    that path is confirmed; guessing it would only produce a 404 in the frame.

function parse(url) {
  if (typeof url !== 'string') return null
  const text = url.trim()
  if (!text) return null
  try {
    const u = new URL(text)
    // Only a web URL is a login link: `javascript:`/`data:` parse fine but would
    // be pasted into a browser address bar as code, not as a remote login.
    return u.protocol === 'http:' || u.protocol === 'https:' ? u : null
  } catch { return null }
}

// The process token exactly as the server printed it. It is copied through
// verbatim (never decoded and re-encoded) so a token with % or + still matches
// what the remote compares against.
function rawToken(u) {
  const search = u.search.replace(/^\?/, '')
  for (const pair of search.split('&')) {
    if (pair.startsWith('token=')) return pair.slice('token='.length)
  }
  return ''
}

// '' for a URL without a token, so the pane can tell "connected" from "connected
// with a reusable credential".
export function tokenOf(url) {
  const u = parse(url)
  return u ? rawToken(u) : ''
}

// What the user copies. A valid URL is returned unchanged (the login link IS
// the token URL; stripping or normalizing it would break the paste). Anything
// that is not a URL yields '' — copying garbage is worse than an empty state.
export function loginLinkOf(url) {
  const text = typeof url === 'string' ? url.trim() : ''
  return parse(text) ? text : ''
}

// One value for the pane: what to copy, what to open, and whether the host is
// connected at all. Keeping the shape here means the API method stays a single
// call and the "no url yet" case is covered without touching ssh.
export function loginInfoOf(url) {
  const link = loginLinkOf(url)
  return { link, entry: officialEntryOf(url), connected: Boolean(link) }
}

// Same origin (protocol + host + port) + same token + root path.
export function officialEntryOf(url, route = '/') {
  const u = parse(url)
  if (!u || !u.origin || u.origin === 'null') return ''
  // A route must be a plain absolute path; protocol-relative or absolute values
  // would navigate the frame off the remote origin.
  const safe = typeof route === 'string' && route.startsWith('/') && !route.startsWith('//')
    ? route.replace(/[?#].*$/, '')
    : '/'
  const token = rawToken(u)
  return u.origin + (safe || '/') + (token ? '?token=' + token : '')
}
