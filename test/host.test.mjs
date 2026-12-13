/** Host-half tests: per-Workspace document validation, sidecar IO, and the route. */
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const home = await mkdtemp(join(tmpdir(), 'dsh-sidebar-groups-'))
process.env.DSH_HOME = home
const host = await import('../lib/index.js')

const logger = { info() {}, warn() {} }
const context = { logger }

/** POST one document through the route handler. */
async function post(payload) {
  const request = new Request('http://127.0.0.1/api/sidebar-groups', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof payload === 'string' ? payload : JSON.stringify(payload),
  })
  const response = await host.handleRequest(context, request)
  return { status: response.status, body: await response.json() }
}

/** GET the document through the route handler. */
async function get() {
  const request = new Request('http://127.0.0.1/api/sidebar-groups', { method: 'GET' })
  const response = await host.handleRequest(context, request)
  return { status: response.status, body: await response.json() }
}

test('normalizes a valid per-Workspace document', () => {
  const { doc, warnings } = host.normalizeDocument({
    revision: 2,
    groups: [
      { id: 'g-a', workspaceId: 'ws-1', name: '  澶嶄範  ', order: 2 },
      { id: 'g-b', workspaceId: 'ws-1', name: '宸ュ叿', order: 1 },
    ],
    assignments: { 'session-1': 'g-a', 'session-2': 'g-b' },
  })
  assert.deepEqual(doc.groups, [
    { id: 'g-b', workspaceId: 'ws-1', name: '宸ュ叿', order: 1 },
    { id: 'g-a', workspaceId: 'ws-1', name: '澶嶄範', order: 2 },
  ])
  assert.deepEqual(doc.assignments, { 'session-1': 'g-a', 'session-2': 'g-b' })
  assert.equal(doc.revision, 2)
  assert.deepEqual(warnings, [])
})

test('drops invalid groups, duplicate names within one Workspace, and orphan assignments', () => {
  const { doc, warnings } = host.normalizeDocument({
    groups: [
      { id: 'g-a', workspaceId: 'ws-1', name: '澶嶄範' },
      { id: 'g-a', workspaceId: 'ws-1', name: 'id 閲嶅' },
      { id: 'bad id', workspaceId: 'ws-1', name: '闈炴硶 id' },
      { id: 'g-c', workspaceId: '', name: '鏃犲伐浣滃尯' },
      { id: 'g-d', workspaceId: 'ws-1', name: '澶嶄範' },
      { id: 'g-e', workspaceId: 'ws-1', name: 'x'.repeat(200) },
      { id: 'g-f', workspaceId: 'ws-2', name: '澶嶄範' },
      'not-an-object',
    ],
    assignments: { 'session-1': 'g-a', 'session-2': 'g-missing', 'bad/id': 'g-f' },
  })
  assert.deepEqual(doc.groups, [
    { id: 'g-a', workspaceId: 'ws-1', name: '澶嶄範', order: 0 },
    { id: 'g-f', workspaceId: 'ws-2', name: '澶嶄範', order: 1 },
  ])
  assert.deepEqual(doc.assignments, { 'session-1': 'g-a' })
  assert.ok(warnings.length >= 4, `expected several warnings, got ${JSON.stringify(warnings)}`)
})

test('rejects non-objects instead of throwing', () => {
  for (const value of [null, undefined, 42, 'text', []]) {
    const { doc } = host.normalizeDocument(value)
    assert.deepEqual(doc.groups, [])
    assert.deepEqual(doc.assignments, {})
  }
})

test('keeps the showArchived view preference and drops invalid values', () => {
  const kept = host.normalizeDocument({ preferences: { showArchived: true } })
  assert.deepEqual(kept.doc.preferences, { showArchived: true })
  const cleared = host.normalizeDocument({ preferences: { showArchived: false } })
  assert.deepEqual(cleared.doc.preferences, { showArchived: false })
  const dropped = host.normalizeDocument({ preferences: { showArchived: 'yes', collapsed: 1 } })
  assert.deepEqual(dropped.doc.preferences, {})
  assert.deepEqual(host.emptyDocument().preferences, {})
})

test('writes and reads the sidecar atomically', async () => {
  const doc = {
    version: 1,
    revision: 1,
    groups: [{ id: 'g-a', workspaceId: 'ws-1', name: '澶嶄範', order: 1 }],
    assignments: { 'session-1': 'g-a' },
    preferences: {},
  }
  await host.writeStoredDocument(doc)
  const file = host.storeFile()
  assert.ok(file.startsWith(home))
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), doc)
  const stored = await host.readStoredDocument()
  assert.deepEqual(stored.doc, doc)
})

test('a corrupt sidecar falls back to the empty document', async () => {
  await writeFile(host.storeFile(), '{oops', 'utf8')
  const stored = await host.readStoredDocument()
  assert.deepEqual(stored.doc.groups, [])
  assert.equal(stored.warnings.length, 1)
})

test('HTTP: POST persists and bumps the revision, GET returns it', async () => {
  const first = await post({ groups: [{ id: 'g-a', workspaceId: 'ws-1', name: '澶嶄範' }], assignments: {} })
  assert.equal(first.status, 200)
  assert.equal(first.body.doc.revision, 1)
  const second = await post({
    groups: [
      { id: 'g-a', workspaceId: 'ws-1', name: '澶嶄範' },
      { id: 'g-b', workspaceId: 'ws-2', name: '宸ュ叿' },
    ],
    assignments: { 'session-9': 'g-b' },
  })
  assert.equal(second.status, 200)
  assert.equal(second.body.doc.revision, 2)
  const loaded = await get()
  assert.deepEqual(loaded.body.doc, second.body.doc)
})

test('HTTP: the showArchived preference round-trips', async () => {
  const posted = await post({ groups: [], assignments: {}, preferences: { showArchived: true } })
  assert.equal(posted.status, 200)
  assert.deepEqual(posted.body.doc.preferences, { showArchived: true })
  const loaded = await get()
  assert.deepEqual(loaded.body.doc.preferences, { showArchived: true })
})

test('HTTP: malformed bodies and methods are refused', async () => {
  const malformed = await post('not json')
  assert.equal(malformed.status, 400)
  assert.equal(malformed.body.error.code, 'invalid-body')
  const putRequest = new Request('http://127.0.0.1/api/sidebar-groups', { method: 'PUT' })
  const putResponse = await host.handleRequest(context, putRequest)
  assert.equal(putResponse.status, 405)
})

test('falls back to ~/.dsh when the Host process has no DSH_HOME', () => {
  const savedHome = process.env.DSH_HOME
  const savedProfile = process.env.USERPROFILE
  delete process.env.DSH_HOME
  process.env.USERPROFILE = home
  try {
    assert.equal(host.dshHome(), join(home, '.dsh'))
    assert.equal(host.storeFile(), join(home, '.dsh', 'dsh-sidebar-groups', 'groups.v1.json'))
  } finally {
    process.env.DSH_HOME = savedHome
    process.env.USERPROFILE = savedProfile
  }
})

test('apply registers one exact route effect', () => {
  const routes = []
  const effects = []
  host.apply({
    connection: { fetch: { register: (route) => { routes.push(route); return async () => {} } } },
    effect: (callback) => { effects.push(callback); return () => {} },
  })
  effects[0]()
  effects[1]()
  effects[2]()
  effects[3]()
  assert.equal(routes.length, 4)
  assert.equal(routes[0].path, '/api/sidebar-groups')
  assert.deepEqual(routes[0].methods, ['GET', 'POST'])
  assert.equal(routes[0].requestBody, 'buffered')
  assert.equal(routes[1].path, '/api/session.rename')
  assert.deepEqual(routes[1].methods, ['POST'])
  assert.equal(routes[1].requestBody, 'buffered')
  assert.equal(routes[2].path, '/api/session.pin')
  assert.deepEqual(routes[2].methods, ['POST'])
  assert.equal(routes[2].requestBody, 'buffered')
  assert.equal(routes[3].path, '/api/session.delete')
  assert.deepEqual(routes[3].methods, ['POST'])
  assert.equal(routes[3].requestBody, 'buffered')
})

async function pin(payload) {
  const request = new Request('http://127.0.0.1/api/session.pin', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof payload === 'string' ? payload : JSON.stringify(payload),
  })
  const response = await host.handlePinRequest(pinContext, request)
  return { status: response.status, body: await response.json() }
}

const pinCalls = []
const pinContext = {
  logger,
  workspaceRegistry: {
    async pinSession(sessionId) { pinCalls.push(['pin', sessionId]) },
    async unpinSession(sessionId) { pinCalls.push(['unpin', sessionId]) },
  },
}

test('pin route pins and unpins through the Workspace registry', async () => {
  pinCalls.length = 0
  const pinned = await pin({ sessionId: 'session-ok', pinned: true })
  assert.equal(pinned.status, 200)
  assert.deepEqual(pinned.body, { ok: true, sessionId: 'session-ok', pinned: true })
  const unpinned = await pin({ sessionId: 'session-ok', pinned: false })
  assert.equal(unpinned.status, 200)
  assert.equal(unpinned.body.pinned, false)
  assert.deepEqual(pinCalls, [['pin', 'session-ok'], ['unpin', 'session-ok']])
})

test('pin route validates its body', async () => {
  assert.equal((await pin({ sessionId: 'bad id', pinned: true })).body.error.code, 'invalid-session')
  assert.equal((await pin({ sessionId: 'session-ok', pinned: 'yes' })).body.error.code, 'invalid-pinned')
})

async function rename(payload) {
  const request = new Request('http://127.0.0.1/api/session.rename', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof payload === 'string' ? payload : JSON.stringify(payload),
  })
  const response = await host.handleRenameRequest(renameContext, request)
  return { status: response.status, body: await response.json() }
}

const renameCalls = []
const renameContext = {
  logger,
  sessionController: {
    async rename({ sessionId, title }) {
      if (sessionId === 'session-missing') {
        const error = new Error('session not found')
        error.code = 'session/not-found'
        throw error
      }
      if (sessionId === 'session-broken') throw new Error('gateway exploded')
      renameCalls.push({ sessionId, title })
      return { title, seq: 12 }
    },
  },
}

test('rename route normalizes the title and calls the official service', async () => {
  renameCalls.length = 0
  const result = await rename({ sessionId: 'session-ok', title: '  EE6108   复习手册  ' })
  assert.equal(result.status, 200)
  assert.deepEqual(result.body, { ok: true, title: 'EE6108 复习手册', seq: 12 })
  assert.deepEqual(renameCalls, [{ sessionId: 'session-ok', title: 'EE6108 复习手册' }])
})

test('rename route rejects malformed ids and titles', async () => {
  assert.deepEqual((await rename({ sessionId: 'bad id', title: 'x' })).body.error.code, 'invalid-session')
  assert.deepEqual((await rename({ sessionId: 'session-ok', title: '   ' })).body.error.code, 'invalid-title')
  assert.deepEqual((await rename({ sessionId: 'session-ok', title: 'x'.repeat(201) })).body.error.code, 'invalid-title')
})

test('rename route reports the Host failure codes', async () => {
  const missing = await rename({ sessionId: 'session-missing', title: 'x' })
  assert.equal(missing.status, 404)
  assert.equal(missing.body.error.code, 'session/not-found')
  const broken = await rename({ sessionId: 'session-broken', title: 'x' })
  assert.equal(broken.status, 500)
})

test('cleanup', async () => {
  await rm(home, { recursive: true, force: true })
})
