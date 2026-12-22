// Read-only diagnostic: what window URL would the Desktop shell receive now?
//
// The shell gets exactly one `ready` IPC message carrying
// `connection.authenticatedUrl(origin)`. installTakeover replaces that method
// while a takeover is active, so calling it here reports the substituted value.
// A local origin means the takeover did not land before `ready` was sent, which
// is the failure mode that made a desktop restart appear to do nothing.
let connection = null
let origin = ''

export function bindShellUrl(ctx) {
  connection = ctx.get('connection') ?? null
}

export function setOrigin(value) {
  origin = value || ''
}

export function shellUrl() {
  if (!connection) return ''
  try {
    return connection.authenticatedUrl(origin)
  } catch (error) {
    return 'error: ' + (error?.message || String(error))
  }
}
