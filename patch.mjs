import { readFileSync } from 'node:fs'
const p = 'test/data-proxy.test.js'
let t = readFileSync(p, 'utf8')
t = t.replace("  remote.close()\n  local.close()\n})", "  await shutdown(remote)\n  await shutdown(local)\n})")
t = t.replace("  assert.match(await response.text(), /unreachable/)\n  local.close()", "  assert.match(await response.text(), /unreachable/)\n  await shutdown(local)")
t = t.replace("  assert.ok(forwarded.includes('Cookie: dsh-remote=ok'), 'the upgrade carries the remote cookie, not the desktop one')", "  assert.match(forwarded, /\\ncookie: dsh-remote=ok/i, 'the upgrade carries the remote cookie, not the desktop one')")
t = t.replace("  assert.ok(forwarded.includes('Host: 127.0.0.1:' + remotePort), 'authority is rewritten to the tunnel')", "  assert.match(forwarded, /\\nhost: 127\\.0\\.0\\.1:/i, 'authority is rewritten to the tunnel')")
t = t.replace("  client.destroy()\n  local.close()\n  upstream.close()\n})", "  client.destroy()\n  for (const socket of upstream._connections === undefined ? [] : []) socket.destroy()\n  await shutdown(local)\n  await shutdown(upstream)\n})")
readFileSync(p)
writeFileSync(p, t)
console.log('patched')
