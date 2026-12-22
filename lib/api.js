// The HTTP face of the pane API: one POST endpoint, JSON in and out.
//
// It is split from the takeover logic so each file stays small; the caller
// supplies the dispatch table, the install directory, and the exit token.

export function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (c) => {
      size += c.length
      if (size > limit) { reject(new Error('请求内容过大')); req.destroy(); return }
      chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

export function send(res, status, payload) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(payload))
}

// Same-origin, or no fetch metadata at all (a non-browser caller such as curl).
export function sameOrigin(req) {
  const site = req.headers['sec-fetch-site']
  return !site || site === 'same-origin' || site === 'none'
}

// Callers are same-origin by design: the in-window exit control and the pane both
// use the relative path `/remote-dsh/api`, which the app protocol handler turns
// into a request to this Host with the Host's own cookie. The token branch is kept
// only as a defensive fallback for a direct cross-origin caller; since nothing
// issues a token any more, `tokenRef.value` is empty and such a caller is refused
// unless it is same-origin. `access-control-*` stays for the same reason — note
// that it cannot rescue a preflight, because the Host's admission gate runs before
// any route handler (that is exactly what produced "Failed to fetch").
export function makeHandler({ dispatch, installDir, tokenRef }) {
  return async (req, res) => {
    // CORS preflight carries no token and performs no action; it must answer
    // before the origin/token gate or browsers block the real POST.
    res.setHeader('access-control-allow-origin', '*')
    res.setHeader('access-control-allow-headers', 'content-type, x-dsh-remote-token')
    res.setHeader('access-control-allow-methods', 'POST, OPTIONS')
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return }
    const authorized = Boolean(tokenRef.value) && req.headers['x-dsh-remote-token'] === tokenRef.value
    if (!authorized && !sameOrigin(req)) return send(res, 403, { ok: false, error: '拒绝跨域请求' })
    if (req.method !== 'POST') { res.writeHead(405, { allow: 'POST' }); res.end(); return }
    try {
      const body = JSON.parse(await readBody(req))
      send(res, 200, { ok: true, result: await dispatch(body.method, body.params || {}, installDir) })
    } catch (error) {
      send(res, 400, { ok: false, error: error instanceof Error ? error.message : String(error) })
    }
  }
}
