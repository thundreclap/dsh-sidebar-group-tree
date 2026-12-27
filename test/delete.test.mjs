/** Host-half tests: the delete route delegates to the official 0.4 Workspace registry. */
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const home = await mkdtemp(join(tmpdir(), 'dsh-sidebar-groups-delete-'))
process.env.DSH_HOME = home
const host = await import('../lib/index.js')

/**
 * Fake Host context whose registry records deleteSession calls and can fail by error name.
 * @param options - archived ids, descendants, forced failure name, and custom result.
 */
function fakeContext(options = {}) {
  const archived = [...(options.archived ?? [])]
  const calls = []
  const registry = options.registry === undefined ? {
    get archivedSessionIds() { return archived },
    async deleteSession(sessionId) {
      calls.push(sessionId)
      if (options.fail !== undefined) {
        const error = new Error(`stub failure: ${options.fail}`)
        error.name = options.fail
        throw error
      }
      if (typeof options.result === 'function') return options.result(sessionId)
      return [sessionId, ...(options.descendants ?? [])]
    },
  } : options.registry
  return {
    calls,
    ctx: {
      logger: { info() {}, warn() {} },
      workspaceRegistry: registry,
    },
  }
}

/** POST one deletion request to the route handler. */
async function remove(ctx, payload) {
  const request = new Request('http://127.0.0.1/api/session.delete', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof payload === 'string' ? payload : JSON.stringify(payload),
  })
  const response = await host.handleDeleteRequest(ctx, request)
  return { status: response.status, body: await response.json() }
}

test('deletes one archived Session through workspaceRegistry.deleteSession', async () => {
  const { ctx, calls } = fakeContext({ archived: ['session-root'], descendants: ['session-child'] })
  const result = await remove(ctx, { sessionId: 'session-root' })
  assert.equal(result.status, 200)
  assert.equal(result.body.ok, true)
  assert.deepEqual(result.body.deletedSessionIds, ['session-root', 'session-child'])
  assert.deepEqual(result.body.removed, [])
  assert.deepEqual(result.body.skipped, [])
  assert.deepEqual(result.body.warnings, [])
  assert.deepEqual(calls, ['session-root'])
})

test('falls back to the root id when the registry returns no list', async () => {
  const { ctx } = fakeContext({ archived: ['session-root'], result: () => undefined })
  const result = await remove(ctx, { sessionId: 'session-root' })
  assert.equal(result.status, 200)
  assert.deepEqual(result.body.deletedSessionIds, ['session-root'])
})

test('refuses a Session that is not archived and never calls the registry', async () => {
  const { ctx, calls } = fakeContext({ archived: [] })
  const result = await remove(ctx, { sessionId: 'session-root' })
  assert.equal(result.status, 409)
  assert.equal(result.body.error.code, 'not-archived')
  assert.deepEqual(calls, [])
})

test('rejects malformed ids before touching the registry', async () => {
  const { ctx, calls } = fakeContext({ archived: ['../session', 'bad id', ''] })
  for (const sessionId of ['../session', 'bad id', '', 'a/b', 42]) {
    const result = await remove(ctx, { sessionId })
    assert.equal(result.status, 400, `id ${String(sessionId)}`)
    assert.equal(result.body.error.code, 'invalid-session-id')
  }
  assert.deepEqual(calls, [])
})

test('maps every registry deletion refusal to a stable route code', async () => {
  const cases = [
    ['WorkspaceUnknownSessionError', 409, 'session-missing'],
    ['WorkspaceSessionDeleteOriginError', 409, 'session-subagent'],
    ['WorkspaceSessionDeleteUnsupportedError', 503, 'delete-unsupported'],
    ['WorkspaceSessionReleaseTimeoutError', 409, 'session-retained'],
    ['SessionAlreadyOwnedError', 409, 'session-retained'],
    ['WorkspaceSessionDeleteFailedError', 500, 'delete-failed'],
    ['SomeUnexpectedError', 500, 'internal'],
  ]
  for (const [name, status, code] of cases) {
    const { ctx } = fakeContext({ archived: ['session-root'], fail: name })
    const result = await remove(ctx, { sessionId: 'session-root' })
    assert.equal(result.status, status, name)
    assert.equal(result.body.error.code, code, name)
  }
})

test('an older registry without deleteSession is refused, not faked', async () => {
  const registry = { get archivedSessionIds() { return ['session-root'] } }
  const { ctx } = fakeContext({ archived: ['session-root'], registry })
  const result = await remove(ctx, { sessionId: 'session-root' })
  assert.equal(result.status, 503)
  assert.equal(result.body.error.code, 'delete-unsupported')
})

test('a registry that does not expose its archive set is refused', async () => {
  const { ctx } = fakeContext({ registry: {} })
  const result = await remove(ctx, { sessionId: 'session-root' })
  assert.equal(result.status, 503)
  assert.equal(result.body.error.code, 'registry-unavailable')
})

test('HTTP contract: methods, malformed and oversized bodies', async () => {
  const { ctx } = fakeContext({ archived: ['session-root'] })
  const getResponse = await host.handleDeleteRequest(ctx, new Request('http://127.0.0.1/api/session.delete', { method: 'GET' }))
  assert.equal(getResponse.status, 405)

  const malformed = await remove(ctx, '{oops')
  assert.equal(malformed.status, 400)
  assert.equal(malformed.body.error.code, 'invalid-body')

  const arrayBody = await remove(ctx, [])
  assert.equal(arrayBody.status, 400)
  assert.equal(arrayBody.body.error.code, 'invalid-body')

  const huge = await remove(ctx, JSON.stringify({ sessionId: 'session-root', pad: 'x'.repeat(5000) }))
  assert.equal(huge.status, 413)
  assert.equal(huge.body.error.code, 'body-too-large')
})

test('the plugin no longer ships its own on-disk deletion helpers', () => {
  for (const name of ['collectTargets', 'removeSessionArtifacts', 'assertTargetsReleased', 'projectionCacheFile']) {
    assert.equal(host[name], undefined, `${name} should be gone`)
  }
  assert.equal(typeof host.deleteArchivedSession, 'function')
})

test('cleanup', async () => {
  await rm(home, { recursive: true, force: true })
})
