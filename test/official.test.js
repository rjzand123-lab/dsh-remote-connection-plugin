// The official remote-connection surfaces are pure URL math on the url start()
// already stored, so they are tested without ssh, a server, or a browser.
//
// Two rules matter:
//  - the login link is the token URL itself (official `loginUrl` semantics):
//    normalizing or stripping it would break the paste;
//  - the entry keeps the SAME origin and token but the root path, because the
//    official settings route is not knowable from here and guessing it would
//    only put a 404 in the frame.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { loginInfoOf, loginLinkOf, officialEntryOf, tokenOf } from '../lib/official.js'

const URL_WITH_TOKEN = 'http://127.0.0.1:3080/?token=abc123'

test('the login link keeps the token and is returned verbatim', () => {
  assert.equal(loginLinkOf(URL_WITH_TOKEN), URL_WITH_TOKEN)
  assert.equal(loginLinkOf('http://127.0.0.1:3080/?token=' + encodeURIComponent('a b/c')), 'http://127.0.0.1:3080/?token=a%20b%2Fc')
})

test('a url without a token is still a login link, unchanged', () => {
  assert.equal(loginLinkOf('http://127.0.0.1:3080/'), 'http://127.0.0.1:3080/')
  assert.equal(tokenOf('http://127.0.0.1:3080/'), '')
})

test('the entry keeps origin and token but is the root path', () => {
  assert.equal(officialEntryOf(URL_WITH_TOKEN), 'http://127.0.0.1:3080/?token=abc123')
  assert.equal(officialEntryOf('http://127.0.0.1:3080/app/session/7?token=abc123'), 'http://127.0.0.1:3080/?token=abc123')
  assert.equal(officialEntryOf('https://box.example.com:8443/?token=t0k'), 'https://box.example.com:8443/?token=t0k')
})

test('the entry without a token is the bare origin root', () => {
  assert.equal(officialEntryOf('http://127.0.0.1:3080/#/settings'), 'http://127.0.0.1:3080/')
})

test('the token is copied through, never re-encoded', () => {
  assert.equal(tokenOf('http://127.0.0.1:3080/?x=1&token=a%2Fb%2Bc&y=2'), 'a%2Fb%2Bc')
  assert.equal(officialEntryOf('http://127.0.0.1:3080/?x=1&token=a%2Fb%2Bc&y=2'), 'http://127.0.0.1:3080/?token=a%2Fb%2Bc')
})

test('a route override is honoured but never leaves the origin', () => {
  assert.equal(officialEntryOf(URL_WITH_TOKEN, '/settings/remote'), 'http://127.0.0.1:3080/settings/remote?token=abc123')
  assert.equal(officialEntryOf(URL_WITH_TOKEN, '//evil.example.com/x'), 'http://127.0.0.1:3080/?token=abc123')
  assert.equal(officialEntryOf(URL_WITH_TOKEN, 'https://evil.example.com/x'), 'http://127.0.0.1:3080/?token=abc123')
})

test('garbage input never throws and yields an empty answer', () => {
  for (const bad of ['', '   ', 'not a url', 'javascript:alert(1)', '/relative', undefined, null, 42, {}, []]) {
    assert.equal(loginLinkOf(bad), '', String(bad))
    assert.equal(officialEntryOf(bad), '', String(bad))
    assert.equal(tokenOf(bad), '', String(bad))
  }
})

test('login-info answers empty for a host that was never connected', () => {
  // The Host reads session(alias).url; an unknown alias has no session at all,
  // so dispatch passes '' and the pane must hide the buttons instead of erroring.
  assert.deepEqual(loginInfoOf(''), { link: '', entry: '', connected: false })
  assert.deepEqual(loginInfoOf(undefined), { link: '', entry: '', connected: false })
})

test('login-info answers both surfaces for a connected host', () => {
  assert.deepEqual(loginInfoOf(URL_WITH_TOKEN), { link: URL_WITH_TOKEN, entry: 'http://127.0.0.1:3080/?token=abc123', connected: true })
})

// The pane must reach these through the Host method, not by rebuilding URLs in
// the browser entry: that entry may not require sibling modules at all. The
// standalone connect flow stays as hidden logic: no visible button may render it.
test('the pane keeps the official-link logic hidden and renders no connect button', () => {
  const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
  assert.match(source, /call\('login-info'/, 'must keep the Host call for the official surfaces')
  assert.match(source, /clipboard\.writeText/, 'must keep the copy logic')
  assert.match(source, /返回主页/, 'must keep the way back from the official entry')
  assert.doesNotMatch(source, /onClick: act\.connect/, 'must not render a 连接 button')
  assert.doesNotMatch(source, /onClick: act\.disconnect/, 'must not render a 断开 button')
  assert.doesNotMatch(source, /onClick: act\.copyLogin/, 'must not render a login-link button')
  assert.doesNotMatch(source, /onClick: act\.openOfficial/, 'must not render an official-entry button')
})

// dispatch cannot be driven without a real ssh host, so the wiring it must keep
// is pinned at the source level: the method exists, it is served by the pure
// module, and it reads the url start() stored rather than opening a session.
test('the Host exposes login-info from the session url only', () => {
  const source = readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
  assert.match(source, /import \{ loginInfoOf \} from '\.\/official\.js'/, 'must use the pure module')
  assert.match(source, /method === 'login-info'/, 'must register the method')
  assert.match(source, /function loginInfo\(alias\) \{ return loginInfoOf\(urlOf\(alias\)\) \}/, 'must be a pure read')
  assert.match(source, /sessions\.get\(alias\)\?\.url/, 'must read the stored url, not create a session')
  // The new method must not change an existing return shape: dispatch still
  // answers the original methods verbatim.
  for (const method of ['hosts', 'probe', 'install', 'start', 'takeover', 'apply-takeover', 'leave', 'state', 'shell-url', 'restart-shell', 'stop']) {
    assert.ok(source.includes("method === '" + method + "'"), method + ' must stay registered')
  }
})
