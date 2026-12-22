// Absolute-URL shim for the taken-over window.
//
// The document always lives at `dsh-app://app/`, so any ABSOLUTE URL a remote
// plugin builds — `http://127.0.0.1:<port>/scene-frame/...`, `ws://127.0.0.1:<port>/…`
// — is cross-origin and bypasses the Host entirely: Chromium dials the SSH tunnel
// directly, carries no remote cookie (the proxy deliberately strips the remote
// `set-cookie`, see proxy.js), and the feature shows up as 401/404 with NOTHING in
// the plugin log, because the request never reached the Host.
//
// The fix is to put those URLs back on the Host's own road: an absolute URL that
// names the tunnel's base port becomes a RELATIVE path, which the `dsh-app:`
// protocol handler forwards to the local Host, where the proxy adds the remote
// cookie. WebSocket URLs cannot be relative, so they are re-pointed at the local
// Host's port instead — the proxy replays the upgrade with the same cookie.
//
// Ports other than the base one are left alone on purpose: the tunnel forwards
// them (wallpaper media listens on its own port) and the proxy only knows how to
// reach the base port, so rewriting them would send the request to the wrong
// place. They keep working exactly as before — direct, cookie-less.
//
// Rewrites are counted and reported to the plugin log through the control API,
// so "a feature loaded its data from a raw tunnel URL" stops being invisible.

// Exported as a plain function declaration and inlined with toString() into the
// page script, so the behaviour under test is byte-for-byte the behaviour the
// window gets. Keep it self-contained: no module-level references.
export function rewriteHttpUrl(value, base) {
  if (typeof value !== 'string' || !value || !base) return value
  const match = /^(?:https?:)?\/\/(\[[0-9a-fA-F:.]+\]|[^/?#:]+)(?::(\d+))?(?=[/?#]|$)/.exec(value)
  if (!match) return value
  const host = match[1].toLowerCase()
  const shell = host === 'dsh-app'
  const loopback = shell || host === '127.0.0.1' || host === 'localhost' || host === '[::1]' || host === '::1'
  if (!loopback) return value
  const port = match[2] ? Number(match[2]) : 0
  // A port-less loopback URL means :80, which is not the tunnel; only the shell's
  // own origin may be port-less.
  if (!port && !shell) return value
  if (port && port !== Number(base)) return value
  const rest = value.slice(match[0].length)
  return rest.charAt(0) === '/' ? rest : '/' + rest
}

export function rewriteWsUrl(value, base, local) {
  if (typeof value !== 'string' || !value || !local) return value
  const match = /^(wss?):\/\/(\[[0-9a-fA-F:.]+\]|[^/?#:]+)(?::(\d+))?([\s\S]*)$/.exec(value)
  if (!match) return value
  const host = match[2].toLowerCase()
  const shell = host === 'dsh-app'
  const loopback = shell || host === '127.0.0.1' || host === 'localhost' || host === '[::1]' || host === '::1'
  if (!loopback) return value
  const port = match[3] ? Number(match[3]) : 0
  if (!port && !shell) return value
  if (port && port !== Number(base)) return value
  const tail = match[4] || '/'
  return 'ws://127.0.0.1:' + local + (tail.charAt(0) === '/' ? tail : '/' + tail)
}

export function renderShimScript({ basePort, localPort, api = '/remote-dsh/api' } = {}) {
  const config = JSON.stringify({ base: Number(basePort) || 0, local: Number(localPort) || 0, api })
  return `(() => {
  const CFG = ${config}
  if (!CFG.base) return
  const rewriteHttpUrl = ${rewriteHttpUrl.toString()}
  const rewriteWsUrl = ${rewriteWsUrl.toString()}
  const state = { http: 0, ws: 0, samples: [] }
  const noticed = (kind, original) => {
    if (kind === 'ws') state.ws += 1
    else state.http += 1
    if (state.samples.length < 8) state.samples.push(String(original).slice(0, 140))
  }
  const http = (value) => {
    try {
      const out = rewriteHttpUrl(value, CFG.base)
      if (out !== value) noticed('http', value)
      return out
    } catch (e) { return value }
  }
  const ws = (value) => {
    try {
      const out = rewriteWsUrl(value, CFG.base, CFG.local)
      if (out !== value) noticed('ws', value)
      return out
    } catch (e) { return value }
  }
  const srcset = (value) => String(value).split(',').map((part) => {
    const bits = part.trim().split(/\\s+/)
    if (bits[0]) bits[0] = http(bits[0])
    return bits.join(' ')
  }).join(', ')
  const originRe = new RegExp('(?:https?:)?//(?:127\\\\.0\\\\.0\\\\.1|localhost|\\\\[::1\\\\]|dsh-app)(?::' + CFG.base + ')?', 'gi')
  const css = (value) => (typeof value === 'string' ? value.replace(originRe, '') : value)

  // fetch / XHR / EventSource / WebSocket
  const origFetch = window.fetch
  if (typeof origFetch === 'function') {
    window.fetch = function (input, init) {
      try {
        if (typeof input === 'string') input = http(input)
        else if (input && typeof input === 'object' && typeof input.url === 'string') {
          const next = http(input.url)
          if (next !== input.url) input = new Request(next, input)
        }
      } catch (e) {}
      return origFetch.call(this, input, init)
    }
  }
  const xhrOpen = XMLHttpRequest.prototype.open
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    let target = url
    try { target = http(String(url)) } catch (e) {}
    return xhrOpen.call(this, method, target, ...rest)
  }
  const OrigEventSource = window.EventSource
  if (typeof OrigEventSource === 'function') {
    window.EventSource = new Proxy(OrigEventSource, {
      construct(target, args, self) {
        try { if (args.length) args[0] = http(String(args[0])) } catch (e) {}
        return Reflect.construct(target, args, self)
      },
    })
  }
  const OrigWebSocket = window.WebSocket
  if (typeof OrigWebSocket === 'function') {
    window.WebSocket = new Proxy(OrigWebSocket, {
      construct(target, args, self) {
        try { if (args.length) args[0] = ws(String(args[0])) } catch (e) {}
        return Reflect.construct(target, args, self)
      },
    })
  }

  // Element URL properties
  const hookProp = (proto, prop, map) => {
    try {
      const descriptor = Object.getOwnPropertyDescriptor(proto, prop)
      if (!descriptor || typeof descriptor.set !== 'function' || descriptor.configurable === false) return
      Object.defineProperty(proto, prop, Object.assign({}, descriptor, {
        set(value) {
          let next = value
          try { next = map(String(value)) } catch (e) {}
          descriptor.set.call(this, next)
        },
      }))
    } catch (e) {}
  }
  const imageLike = [['HTMLImageElement', ['src']], ['HTMLVideoElement', ['src', 'poster']], ['HTMLAudioElement', ['src']],
    ['HTMLSourceElement', ['src']], ['HTMLTrackElement', ['src']], ['HTMLScriptElement', ['src']],
    ['HTMLEmbedElement', ['src']], ['HTMLLinkElement', ['href']]]
  for (const [name, props] of imageLike) {
    const Ctor = window[name]
    if (!Ctor) continue
    for (const prop of props) hookProp(Ctor.prototype, prop, http)
  }
  for (const name of ['HTMLImageElement', 'HTMLSourceElement']) {
    const Ctor = window[name]
    if (Ctor) hookProp(Ctor.prototype, 'srcset', srcset)
  }
  const cssProto = window.CSSStyleDeclaration && window.CSSStyleDeclaration.prototype
  if (cssProto) {
    for (const prop of ['backgroundImage', 'background', 'maskImage', 'borderImageSource', 'listStyleImage']) {
      hookProp(cssProto, prop, css)
    }
    const setProperty = cssProto.setProperty
    if (typeof setProperty === 'function') {
      cssProto.setProperty = function (name, value, priority) {
        let next = value
        try { next = css(String(value)) } catch (e) {}
        return setProperty.call(this, name, next, priority)
      }
    }
  }
  const setAttribute = Element.prototype.setAttribute
  Element.prototype.setAttribute = function (name, value) {
    let next = value
    try {
      const key = String(name).toLowerCase()
      if (key === 'src' || key === 'href' || key === 'poster' || key === 'data') next = http(String(value))
      else if (key === 'srcset') next = srcset(String(value))
      else if (key === 'style') next = css(String(value))
    } catch (e) {}
    return setAttribute.call(this, name, next)
  }

  // Report once the window has settled, then only when the counts moved: the log
  // is the only place this class of request can be seen from.
  let reported = ''
  const report = () => {
    const stamp = state.http + '/' + state.ws
    if (stamp === '0/0' || stamp === reported) return
    reported = stamp
    try {
      fetch(CFG.api, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify({ method: 'client-note', params: { event: 'rewrite', fields: { http: state.http, ws: state.ws, samples: state.samples } } }),
      }).catch(() => {})
    } catch (e) {}
  }
  setTimeout(report, 5000)
  setInterval(report, 30000)
})()`
}