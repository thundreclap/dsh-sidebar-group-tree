/** Host-half tests: route contract and the on-disk purge, in a private temp home. */
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const home = await mkdtemp(join(tmpdir(), 'dsh-session-delete-'))
process.env.DSH_HOME = home
const host = await import('../lib/index.js')

/**
 * Build one materialized Session on disk.
 * @param id - Session id.
 * @param options - cwd slug, extra files, and whether to write a projection record.
 */
async function materialize(id, options = {}) {
  const project = options.project ?? '--D-test--'
  const dir = join(home, 'sessions', project, id)
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'session.v4.jsonl.zstd'), 'frames')
  if (options.projection !== false) {
    const cache = join(home, 'storages', 'session_projcache', 'sessions')
    await mkdir(cache, { recursive: true })
    await writeFile(join(cache, `${id}.json`), '{}')
  }
  return join(dir, 'session.v4.jsonl.zstd')
}

/**
 * Snapshot shape the persistence seam returns.
 * @param id - Session id.
 * @param locationPath - the selected physical generation.
 * @param extra - header fields such as origin and parentSession.
 */
function snapshot(id, locationPath, extra = {}) {
  return { header: { id, ...extra }, location: locationPath === undefined ? undefined : { kind: 'jsonl', path: locationPath }, revision: id }
}

/**
 * Fake Host context with only what the plugin reads.
 * @param options - stored snapshots, archived ids, and live agent ids.
 */
function fakeContext(options = {}) {
  const byId = new Map((options.snapshots ?? []).map((entry) => [String(entry.header.id), entry]))
  const archived = [...(options.archived ?? [])]
  const pinned = [...(options.pinned ?? [])]
  const live = options.live instanceof Set ? options.live : new Set(options.live ?? [])
  const liveSessions = options.liveSessions ?? new Set()
  const turnBoundary = options.turnBoundary ?? {}
  const calls = { unarchived: [], unpinned: [] }
  return {
    calls,
    get(name) {
      if (name === 'agents') {
        return {
          get: (id) => (live.has(String(id)) ? { id: String(id) } : undefined),
          turnBoundaryOf: (session) => turnBoundary[String(session.id)],
        }
      }
      if (name === 'sessions') {
        return { get: (id) => (liveSessions.has(String(id)) ? { id: String(id) } : undefined) }
      }
      return undefined
    },
    logger: { info() {}, warn() {} },
    sessionPersistence: {
      list: async () => [...byId.values()],
      stat: async (id) => byId.get(String(id)),
    },
    workspaceRegistry: {
      get archivedSessionIds() { return archived },
      async unarchiveSession(id) {
        calls.unarchived.push(String(id))
        const index = archived.indexOf(String(id))
        if (index >= 0) archived.splice(index, 1)
      },
      async unpinSession(id) {
        calls.unpinned.push(String(id))
        const index = pinned.indexOf(String(id))
        if (index >= 0) pinned.splice(index, 1)
      },
    },
  }
}

/** Post a JSON envelope through the route handler. */
async function post(ctx, payload) {
  const request = new Request('http://127.0.0.1/api/session.delete', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof payload === 'string' ? payload : JSON.stringify(payload),
  })
  const response = await host.handleDeleteRequest(ctx, request)
  return { status: response.status, body: await response.json() }
}

test('deletes an archived Session: log directory, projection record, and marks', async () => {
  const id = 'session-aaaa'
  const location = await materialize(id)
  const ctx = fakeContext({ snapshots: [snapshot(id, location)], archived: [id], pinned: [id] })
  const result = await host.deleteArchivedSession(ctx, id)
  assert.deepEqual(result.deletedSessionIds, [id])
  assert.equal(result.warnings.length, 0)
  await assert.rejects(readFile(location))
  await assert.rejects(readFile(host.projectionCacheFile(id)))
  assert.deepEqual(ctx.calls.unarchived, [id])
  assert.deepEqual(ctx.calls.unpinned, [id])
})

test('refuses a Session that is not archived and leaves it untouched', async () => {
  const id = 'session-bbbb'
  const location = await materialize(id)
  const ctx = fakeContext({ snapshots: [snapshot(id, location)], archived: [] })
  await assert.rejects(host.deleteArchivedSession(ctx, id), { code: 'not-archived' })
  assert.equal((await readFile(location)).length > 0, true)
})

test('reports session-missing when nothing is stored for the id', async () => {
  const ctx = fakeContext({ snapshots: [], archived: ['session-zzzz'] })
  await assert.rejects(host.deleteArchivedSession(ctx, 'session-zzzz'), { code: 'session-missing' })
})

test('deletes an archived but never-materialized Session through its cache record', async () => {
  const id = 'session-yyyy'
  const cacheDir = join(home, 'storages', 'session_projcache', 'sessions')
  await mkdir(cacheDir, { recursive: true })
  const cacheFile = join(cacheDir, `${id}.json`)
  await writeFile(cacheFile, '{}')
  const ctx = fakeContext({ snapshots: [], archived: [id] })
  const result = await host.deleteArchivedSession(ctx, id)
  assert.deepEqual(result.deletedSessionIds, [id])
  assert.equal(result.removed[0].paths.length > 0, true)
  await assert.rejects(readFile(cacheFile))
})

test('refuses a Session whose agent is still live', async () => {
  const id = 'session-cccc'
  const location = await materialize(id)
  const ctx = fakeContext({ snapshots: [snapshot(id, location)], archived: [id], live: [id] })
  await assert.rejects(host.deleteArchivedSession(ctx, id, { graceMs: 20 }), { code: 'session-retained' })
  assert.equal((await readFile(location)).length > 0, true)
})

test('names a running turn separately from a merely retained conversation', async () => {
  const id = 'session-rrrr'
  const location = await materialize(id)
  const ctx = fakeContext({
    snapshots: [snapshot(id, location)],
    archived: [id],
    live: [id],
    liveSessions: new Set([id]),
    turnBoundary: { [id]: { openTurnStartSeq: 7 } },
  })
  await assert.rejects(host.deleteArchivedSession(ctx, id, { graceMs: 20 }), { code: 'session-running' })
  assert.equal((await readFile(location)).length > 0, true)
})

test('waits for an Agent that unloads right after the request starts', async () => {
  const id = 'session-wwww'
  const location = await materialize(id)
  const live = new Set([id])
  const ctx = fakeContext({ snapshots: [snapshot(id, location)], archived: [id], live })
  setTimeout(() => { live.delete(id) }, 60)
  const result = await host.deleteArchivedSession(ctx, id, { graceMs: 1000 })
  assert.deepEqual(result.deletedSessionIds, [id])
  await assert.rejects(readFile(location))
})

test('refuses path traversal and malformed ids before touching the registry', async () => {
  const ctx = fakeContext({ snapshots: [], archived: [] })
  for (const id of ['../outside', 'a/b', '', 'x'.repeat(300)]) {
    await assert.rejects(host.deleteArchivedSession(ctx, id), { code: 'invalid-session-id' })
  }
  assert.equal(ctx.calls.unarchived.length, 0)
})

test('cascades to subagent descendants but keeps forks and side Sessions', async () => {
  const root = 'session-dddd'
  const child = 'session-eeee'
  const grandchild = 'session-ffff'
  const fork = 'session-gggg'
  const side = 'session-hhhh'
  const rootLocation = await materialize(root)
  const childLocation = await materialize(child)
  const grandchildLocation = await materialize(grandchild)
  const forkLocation = await materialize(fork)
  const sideLocation = await materialize(side)
  const ctx = fakeContext({
    snapshots: [
      snapshot(root, rootLocation),
      snapshot(child, childLocation, { origin: 'subagent', parentSession: root }),
      snapshot(grandchild, grandchildLocation, { origin: 'subagent', parentSession: child }),
      snapshot(fork, forkLocation, { parentSession: root }),
      snapshot(side, sideLocation, { origin: 'side', parentSession: root }),
    ],
    archived: [root],
  })
  const result = await host.deleteArchivedSession(ctx, root)
  assert.deepEqual(result.deletedSessionIds, [root, child, grandchild])
  for (const path of [rootLocation, childLocation, grandchildLocation]) await assert.rejects(readFile(path))
  assert.equal((await readFile(forkLocation)).length > 0, true)
  assert.equal((await readFile(sideLocation)).length > 0, true)
})

test('refuses a directory that holds no Session log', async () => {
  const id = 'session-iiii'
  const stray = join(home, 'not-a-session', id)
  await mkdir(stray, { recursive: true })
  await writeFile(join(stray, 'important.txt'), 'keep me')
  await materialize(id, { projection: false })
  const location = join(stray, 'session.v4.jsonl.zstd')
  const ctx = fakeContext({ snapshots: [snapshot(id, location)], archived: [id] })
  await assert.rejects(host.deleteArchivedSession(ctx, id), { code: 'unsafe-path' })
  assert.equal((await readFile(join(stray, 'important.txt'), 'utf8')), 'keep me')
})

test('HTTP contract: success, method, body, and refusal statuses', async () => {
  const id = 'session-jjjj'
  const location = await materialize(id)
  const ctx = fakeContext({ snapshots: [snapshot(id, location)], archived: [id] })
  const ok = await post(ctx, { sessionId: id })
  assert.equal(ok.status, 200)
  assert.equal(ok.body.ok, true)
  assert.deepEqual(ok.body.deletedSessionIds, [id])

  const notArchivedCtx = fakeContext({ snapshots: [snapshot('session-kkkk', location)], archived: [] })
  const refused = await post(notArchivedCtx, { sessionId: 'session-kkkk' })
  assert.equal(refused.status, 409)
  assert.equal(refused.body.error.code, 'not-archived')

  const malformed = await post(ctx, 'not json')
  assert.equal(malformed.status, 400)
  assert.equal(malformed.body.error.code, 'invalid-body')

  const getRequest = new Request('http://127.0.0.1/api/session.delete', { method: 'GET' })
  const getResponse = await host.handleDeleteRequest(ctx, getRequest)
  assert.equal(getResponse.status, 405)
})

test('cleanup', async () => {
  await rm(home, { recursive: true, force: true })
})
