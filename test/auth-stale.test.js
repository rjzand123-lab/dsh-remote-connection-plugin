// A 401 during the local cookie exchange is the same "token gone" condition as
// an empty candidate list: it must carry code token-stale so the API returns
// needsRestart and the pane keeps the stop-and-restart button.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { authenticate } from '../lib/takeover.js'

test('authenticate marks a 401 as token-stale', async () => {
  const original = globalThis.fetch
  globalThis.fetch = async () => ({
    status: 401,
    headers: { get: () => null },
    body: { cancel: async () => {} },
  })
  try {
    await assert.rejects(
      () => authenticate('http://127.0.0.1:3080', 'stale'),
      (error) => error.code === 'token-stale' && /找不到/.test(error.message) && /停止并重启/.test(error.message),
    )
  } finally {
    globalThis.fetch = original
  }
})

test('authenticate rejects other statuses without the restart code', async () => {
  const original = globalThis.fetch
  globalThis.fetch = async () => ({
    status: 500,
    headers: { get: () => null },
    body: { cancel: async () => {} },
  })
  try {
    await assert.rejects(
      () => authenticate('http://127.0.0.1:3080', 'x'),
      (error) => !error.code && /认证失败/.test(error.message),
    )
  } finally {
    globalThis.fetch = original
  }
})
