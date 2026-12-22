// The injected exit control must be self-contained and must call the LOCAL Host.
// The document is always `dsh-app://app/`, so the only way to reach the local
// Host without CORS is a relative path: the app protocol handler forwards it and
// the takeover proxy leaves `/remote-dsh/**` alone. An absolute URL plus a custom
// header is a cross-origin POST whose OPTIONS preflight the Host refuses with no
// cookie, which is the "退出失败：Failed to fetch" the button used to show.
import assert from 'node:assert/strict'
import { renderExitScript } from '../lib/exit-overlay.js'

const script = renderExitScript()

assert.equal(script.includes('"/remote-dsh/api"'), true, 'the control calls the local Host relatively')
assert.equal(script.includes('http://127.0.0.1'), false, 'no absolute Host origin')
assert.equal(script.includes('x-dsh-remote-token'), false, 'no custom header, so no preflight')
assert.equal(script.includes('text/plain'), true, 'a CORS-safelisted body type')
assert.equal(script.includes('退出远程接管'), true)
// The exit has to stop a server it did not start, or a server-side plugin update
// keeps being served by the old process.
assert.equal(script.includes('forceStop: true'), true, 'exit asks for the remote server to be stopped')
// It belongs in the shell's 40px top strip, clear of the native caption buttons.
assert.equal(script.includes('right:150px'), true, 'top-bar placement')
assert.equal(script.includes('no-drag'), true, 'clickable even if the strip is draggable')

// The generated text must be valid JavaScript on its own.
new Function(script)

// A hostile label must not break out of the generated literal.
const hostile = renderExitScript({ label: 'a"b\nc\\d' })
new Function(hostile)
assert.equal(hostile.includes('a"b'), false)

console.log('exit script generation OK: relative same-origin control, no preflight')
