/**
 * dsh-sidebar-groups — Host half.
 *
 * Stores per-Workspace Session groups for the custom sidebar browser and serves
 * them over one exact Fetch route:
 *
 *   GET  /api/sidebar-groups  → { ok, doc }
 *   POST /api/sidebar-groups  → whole-document replacement { ok, doc, warnings }
 *
 * Groups are view-only organization: a group records its Workspace, a name, and
 * the Sessions filed into it. Nothing here moves files, changes Workspace
 * membership, or touches a Session log. Writes use a sibling temporary file and
 * rename; every field is validated and anything pointing at an unknown
 * Workspace or group is dropped instead of persisted.
 */
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'

/** Absolute registration path of the grouping route, below the shared /api bridge. */
export const ROUTE = '/api/sidebar-groups'

/** Absolute registration path of the Session rename route. */
export const RENAME_ROUTE = '/api/session.rename'

/** Absolute registration path of the Session pin route. */
export const PIN_ROUTE = '/api/session.pin'

/** Absolute registration path of the permanent-delete route. */
export const DELETE_ROUTE = '/api/session.delete'

/** Storage unit directory under DSH_HOME. */
export const STORE_DIRECTORY = 'dsh-sidebar-groups'

/** File name of the single grouping document. */
export const STORE_FILE = 'groups.v1.json'

/** Current document format. */
export const DOC_VERSION = 1

/** Hard dependencies: the Fetch route carrier, session store, and official rename/pin services. */
export const inject = ['connection', 'sessionPersistence', 'sessionController', 'workspaceRegistry']

/** Request bodies are one small document. */
const MAX_REQUEST_BYTES = 256 * 1024

/** Bounds that keep a malformed document from growing without limit. */
const MAX_GROUPS = 500
const MAX_ASSIGNMENTS = 5000
const MAX_GROUP_NAME = 80

/** Group ids and Workspace ids are short safe tokens supplied by the browser. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{1,80}$/

/** A Session id is one safe path segment made of id-safe characters. */
const SESSION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/

/** Longest Session title accepted by the rename route (the title service caps it too). */
const MAX_SESSION_TITLE = 200

/** Delete request bodies are one small envelope. */
const MAX_DELETE_REQUEST_BYTES = 4096

/** A materialized Session directory owns at least one such file. */
const SESSION_LOG_FILE = /^session(\.v\d+)?\.jsonl(\.zstd)?$/

/** Bound a subagent cascade so one request cannot walk an unbounded tree. */
const MAX_CASCADE_SESSIONS = 200

/** How long one delete request waits for a Host Agent to finish unloading. */
export const AGENT_RELEASE_GRACE_MS = 3000

/** Poll interval inside the release grace. */
const AGENT_RELEASE_POLL_MS = 100

/** Storage-domain placement of the projection cache the registry keeps per Session. */
const PROJCACHE_SEGMENTS = ['storages', 'session_projcache', 'sessions']

/**
 * Register the exact Fetch route on the Host connection.
 * @param ctx - the Host plugin context.
 */
export function apply(ctx) {
  ctx.effect(() => ctx.connection.fetch.register({
    path: ROUTE,
    methods: ['GET', 'POST'],
    requestBody: 'buffered',
    fetch: (request) => handleRequest(ctx, request),
  }), 'sidebar-groups: exact Fetch route')
  ctx.effect(() => ctx.connection.fetch.register({
    path: RENAME_ROUTE,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: (request) => handleRenameRequest(ctx, request),
  }), 'sidebar-groups: rename route')
  ctx.effect(() => ctx.connection.fetch.register({
    path: PIN_ROUTE,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: (request) => handlePinRequest(ctx, request),
  }), 'sidebar-groups: pin route')
  ctx.effect(() => ctx.connection.fetch.register({
    path: DELETE_ROUTE,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: (request) => handleDeleteRequest(ctx, request),
  }), 'sidebar-groups: delete route')
}

/**
 * Answer one grouping request.
 * @param ctx - Host context carrying the connection service.
 * @param request - the admitted Fetch request.
 * @returns a JSON response; never throws for a refusal.
 */
export async function handleRequest(ctx, request) {
  try {
    if (request.method === 'GET') {
      const stored = await readStoredDocument()
      return jsonResponse(200, { ok: true, doc: stored.doc })
    }
    if (request.method !== 'POST') {
      return jsonResponse(405, { ok: false, error: { code: 'method-not-allowed', message: 'Use GET or POST.' } })
    }
    const body = await readJsonBody(request)
    const current = await readStoredDocument()
    const normalized = normalizeDocument(body)
    const doc = { ...normalized.doc, revision: current.doc.revision + 1 }
    await writeStoredDocument(doc)
    logInfo(ctx, `sidebar-groups saved revision ${doc.revision}: ${doc.groups.length} group(s)`)
    return jsonResponse(200, { ok: true, doc, warnings: normalized.warnings })
  } catch (error) {
    if (error && error.httpStatus !== undefined) {
      return jsonResponse(error.httpStatus, { ok: false, error: { code: error.code, message: error.message } })
    }
    logWarn(ctx, 'sidebar-groups request failed', error)
    return jsonResponse(500, {
      ok: false,
      error: { code: 'internal', message: error instanceof Error ? error.message : String(error) },
    })
  }
}

/**
 * Rename one Session through the official Session-title service.
 * @param ctx - Host context carrying `sessionController`.
 * @param request - the admitted Fetch request.
 * @returns a JSON response; never throws for a refusal.
 */
export async function handleRenameRequest(ctx, request) {
  try {
    if (request.method !== 'POST') {
      return jsonResponse(405, { ok: false, error: { code: 'method-not-allowed', message: 'Use POST.' } })
    }
    const body = await readJsonBody(request)
    const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : ''
    if (!SESSION_ID_PATTERN.test(sessionId)) {
      return jsonResponse(400, { ok: false, error: { code: 'invalid-session', message: 'A valid Session id is required.' } })
    }
    const title = typeof body.title === 'string' ? body.title.trim().replace(/\s+/g, ' ') : ''
    if (title === '' || title.length > MAX_SESSION_TITLE) {
      return jsonResponse(400, { ok: false, error: { code: 'invalid-title', message: 'The title must be 1-200 characters.' } })
    }
    const renamed = await ctx.sessionController.rename({ sessionId, title })
    logInfo(ctx, `sidebar-groups renamed ${sessionId}`)
    return jsonResponse(200, {
      ok: true,
      title: renamed !== null && typeof renamed === 'object' && typeof renamed.title === 'string' ? renamed.title : title,
      seq: renamed !== null && typeof renamed === 'object' ? renamed.seq : undefined,
    })
  } catch (error) {
    if (error && error.httpStatus !== undefined) {
      return jsonResponse(error.httpStatus, { ok: false, error: { code: error.code, message: error.message } })
    }
    const code = error !== null && typeof error === 'object' && typeof error.code === 'string' ? error.code : 'rename-failed'
    const status = code === 'session/not-found' ? 404 : code.startsWith('session/') ? 409 : 500
    logWarn(ctx, 'sidebar-groups rename failed', error)
    return jsonResponse(status, {
      ok: false,
      error: { code, message: error instanceof Error ? error.message : String(error) },
    })
  }
}

/**
 * Pin or unpin one Session through the official Workspace registry.
 * @param ctx - Host context carrying `workspaceRegistry`.
 * @param request - the admitted Fetch request.
 * @returns a JSON response; never throws for a refusal.
 */
export async function handlePinRequest(ctx, request) {
  try {
    if (request.method !== 'POST') {
      return jsonResponse(405, { ok: false, error: { code: 'method-not-allowed', message: 'Use POST.' } })
    }
    const body = await readJsonBody(request)
    const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : ''
    if (!SESSION_ID_PATTERN.test(sessionId)) {
      return jsonResponse(400, { ok: false, error: { code: 'invalid-session', message: 'A valid Session id is required.' } })
    }
    if (typeof body.pinned !== 'boolean') {
      return jsonResponse(400, { ok: false, error: { code: 'invalid-pinned', message: '`pinned` must be a boolean.' } })
    }
    if (body.pinned) await ctx.workspaceRegistry.pinSession(sessionId)
    else await ctx.workspaceRegistry.unpinSession(sessionId)
    logInfo(ctx, `sidebar-groups ${body.pinned ? 'pinned' : 'unpinned'} ${sessionId}`)
    return jsonResponse(200, { ok: true, sessionId, pinned: body.pinned })
  } catch (error) {
    if (error && error.httpStatus !== undefined) {
      return jsonResponse(error.httpStatus, { ok: false, error: { code: error.code, message: error.message } })
    }
    const code = error !== null && typeof error === 'object' && typeof error.code === 'string' ? error.code : 'pin-failed'
    logWarn(ctx, 'sidebar-groups pin failed', error)
    return jsonResponse(500, {
      ok: false,
      error: { code, message: error instanceof Error ? error.message : String(error) },
    })
  }
}

/**
 * Resolve the sidecar document path.
 * @returns the absolute path, or `undefined` when DSH_HOME is not set.
 */
export function storeFile() {
  const root = resolve(dshHome())
  const file = resolve(root, STORE_DIRECTORY, STORE_FILE)
  if (!file.startsWith(`${root}${sep}`)) throw new Error('sidebar-groups: the store path escapes DSH_HOME')
  return file
}

/**
 * Resolve the DSH home directory.
 *
 * A profile-launched Host may run without `DSH_HOME` in its own process
 * environment (the variable is managed for tool shells, not necessarily
 * inherited by the desktop app). Fall back to the documented default
 * `~/.dsh` instead of failing every read and write.
 * @returns the configured or default home directory.
 */
export function dshHome() {
  const configured = process.env.DSH_HOME
  if (typeof configured === 'string' && configured.trim() !== '') return resolve(configured)
  return resolve(homedir(), '.dsh')
}

/**
 * Read and validate the stored document.
 * @returns the document plus non-fatal warnings; a missing or unreadable file
 *   yields the empty document with a warning instead of an error.
 */
export async function readStoredDocument() {
  const file = storeFile()
  if (file === undefined) return { doc: emptyDocument(), warnings: ['DSH_HOME is not set; grouping is not persisted'] }
  let text
  try {
    text = await readFile(file, 'utf8')
  } catch (error) {
    if (error && error.code === 'ENOENT') return { doc: emptyDocument(), warnings: [] }
    return { doc: emptyDocument(), warnings: [`store unreadable: ${messageOf(error)}`] }
  }
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    return { doc: emptyDocument(), warnings: [`store is not valid JSON: ${messageOf(error)}`] }
  }
  const normalized = normalizeDocument(parsed)
  return { doc: normalized.doc, warnings: normalized.warnings }
}

/**
 * Write the document atomically (sibling temporary file + rename).
 * @param doc - the validated document.
 */
export async function writeStoredDocument(doc) {
  const file = storeFile()
  if (file === undefined) throw new Error('sidebar-groups: DSH_HOME is not set')
  await mkdir(dirname(file), { recursive: true })
  const temporary = `${file}.tmp-${process.pid}`
  await writeFile(temporary, `${JSON.stringify(doc, null, 2)}\n`, 'utf8')
  await rename(temporary, file)
}

/**
 * Validate and normalize one grouping document.
 * @param input - untrusted parsed document.
 * @returns the valid document plus warnings for every dropped field.
 */
export function normalizeDocument(input) {
  const warnings = []
  const source = isPlainObject(input) ? input : {}
  const groups = []
  const usedIds = new Set()
  const namesByWorkspace = new Map()
  const rawGroups = Array.isArray(source.groups) ? source.groups : []
  if (rawGroups.length > MAX_GROUPS) warnings.push(`groups truncated to ${MAX_GROUPS}`)
  for (const raw of rawGroups.slice(0, MAX_GROUPS)) {
    if (!isPlainObject(raw)) {
      warnings.push('group dropped: not an object')
      continue
    }
    const id = typeof raw.id === 'string' ? raw.id : ''
    if (!TOKEN_PATTERN.test(id)) {
      warnings.push(`group dropped: invalid id ${JSON.stringify(id).slice(0, 80)}`)
      continue
    }
    if (usedIds.has(id)) {
      warnings.push(`group dropped: duplicate id ${id}`)
      continue
    }
    const workspaceId = typeof raw.workspaceId === 'string' ? raw.workspaceId : ''
    if (!TOKEN_PATTERN.test(workspaceId)) {
      warnings.push(`group dropped: invalid workspace id for ${id}`)
      continue
    }
    const name = typeof raw.name === 'string' ? raw.name.trim() : ''
    if (name === '' || name.length > MAX_GROUP_NAME) {
      warnings.push(`group dropped: invalid name for ${id}`)
      continue
    }
    const usedNames = namesByWorkspace.get(workspaceId) ?? new Set()
    if (usedNames.has(name)) {
      warnings.push(`group dropped: duplicate name ${name}`)
      continue
    }
    usedNames.add(name)
    namesByWorkspace.set(workspaceId, usedNames)
    const order = Number.isFinite(raw.order) ? raw.order : groups.length
    groups.push({ id, workspaceId, name, order })
    usedIds.add(id)
  }
  groups.sort((left, right) => left.order - right.order || left.name.localeCompare(right.name))

  const assignments = {}
  const rawAssignments = isPlainObject(source.assignments) ? source.assignments : {}
  let assignmentCount = 0
  for (const [sessionId, groupId] of Object.entries(rawAssignments)) {
    if (assignmentCount >= MAX_ASSIGNMENTS) {
      warnings.push(`assignments truncated to ${MAX_ASSIGNMENTS}`)
      break
    }
    if (!SESSION_ID_PATTERN.test(sessionId)) {
      warnings.push(`assignment dropped: invalid session id ${JSON.stringify(sessionId).slice(0, 80)}`)
      continue
    }
    if (typeof groupId !== 'string' || !usedIds.has(groupId)) {
      warnings.push(`assignment dropped: unknown group for ${sessionId}`)
      continue
    }
    assignments[sessionId] = groupId
    assignmentCount += 1
  }

  const revision = Number.isInteger(source.revision) && source.revision >= 0 ? source.revision : 0
  const preferences = {}
  const rawPreferences = isPlainObject(source.preferences) ? source.preferences : {}
  if (typeof rawPreferences.showArchived === 'boolean') preferences.showArchived = rawPreferences.showArchived
  return { doc: { version: DOC_VERSION, revision, groups, assignments, preferences }, warnings }
}

/**
 * Produce the empty document.
 * @returns a fresh document object.
 */
export function emptyDocument() {
  return { version: DOC_VERSION, revision: 0, groups: [], assignments: {}, preferences: {} }
}

/**
 * Report whether a value is a plain object.
 * @param value - candidate.
 * @returns true for `{}`-shaped values.
 */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Read a bounded JSON body.
 * @param request - admitted Fetch request.
 * @returns the parsed object.
 */
async function readJsonBody(request) {
  const text = await request.text()
  if (text.length > MAX_REQUEST_BYTES) throw httpError(413, 'body-too-large', 'The grouping document is too large.')
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    throw httpError(400, 'invalid-body', 'The request body is not valid JSON.')
  }
  if (!isPlainObject(parsed)) throw httpError(400, 'invalid-body', 'The request body must be a JSON object.')
  return parsed
}

/**
 * Build one HTTP failure.
 * @param status - HTTP status.
 * @param code - stable code.
 * @param message - explanation.
 * @returns the error value to throw.
 */
function httpError(status, code, message) {
  const error = new Error(message)
  error.httpStatus = status
  error.code = code
  return error
}

/**
 * Build one JSON response.
 * @param status - HTTP status.
 * @param payload - JSON-serializable body.
 * @returns the Fetch response.
 */
function jsonResponse(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}

/**
 * Format one failure message.
 * @param error - any thrown value.
 * @returns a short message.
 */
function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Log one informational line through the Host logger when it is available.
 * @param ctx - Host context.
 * @param message - line to log.
 */
function logInfo(ctx, message) {
  try {
    ctx.logger?.info?.(message)
  } catch { /* logging must never fail a request */ }
}

/**
 * Log one warning through the Host logger when it is available.
 * @param ctx - Host context.
 * @param message - line to log.
 * @param error - optional failure value.
 */
function logWarn(ctx, message, error) {
  try {
    ctx.logger?.warn?.(message, error)
  } catch { /* logging must never fail a request */ }
}

/* ------------------------------------------------------------------------- *
 * Permanent deletion (folded in from the retired dsh-session-delete bundle)
 * ------------------------------------------------------------------------- */

/** A refusal with an HTTP status and a stable code, safe to show to the user. */
class DeleteRefusal extends Error {
  /**
   * @param status - HTTP status for the response.
   * @param code - stable machine-readable code.
   * @param message - localized-by-caller explanation; the client shows it verbatim.
   */
  constructor(status, code, message) {
    super(message)
    this.name = 'DeleteRefusal'
    this.status = status
    this.code = code
  }
}

/**
 * Answer one permanent-deletion request.
 * @param ctx - Host context carrying the registry, log store, and agent registry.
 * @param request - the admitted Fetch request.
 * @returns a JSON response; never throws for a refusal.
 */
export async function handleDeleteRequest(ctx, request) {
  if (request.method !== 'POST') return jsonResponse(405, { ok: false, error: { code: 'method-not-allowed', message: 'Use POST.' } })
  let body
  try {
    body = await readDeleteBody(request)
  } catch (error) {
    return jsonResponse(error instanceof DeleteRefusal ? error.status : 400, {
      ok: false,
      error: { code: error instanceof DeleteRefusal ? error.code : 'invalid-body', message: messageOf(error) },
    })
  }
  try {
    const result = await deleteArchivedSession(ctx, body?.sessionId)
    logInfo(ctx, `sidebar-groups deleted ${result.deletedSessionIds.length} session(s): ${result.deletedSessionIds.join(', ')}`)
    return jsonResponse(200, { ok: true, ...result })
  } catch (error) {
    if (error instanceof DeleteRefusal) {
      return jsonResponse(error.status, { ok: false, error: { code: error.code, message: error.message } })
    }
    logWarn(ctx, 'sidebar-groups session deletion failed', error)
    return jsonResponse(500, {
      ok: false,
      error: { code: 'internal', message: messageOf(error) },
    })
  }
}

/**
 * Permanently delete one archived Session and its subagent descendants.
 * @param ctx - Host context.
 * @param sessionId - the archived Session to delete.
 * @returns the deleted ids and the removed paths.
 * @throws {DeleteRefusal} for every refused request.
 */
export async function deleteArchivedSession(ctx, sessionId, options = {}) {
  if (typeof sessionId !== 'string' || !SESSION_ID_PATTERN.test(sessionId)) {
    throw new DeleteRefusal(400, 'invalid-session-id', 'Session id is not a valid Session id.')
  }
  const registry = ctx.workspaceRegistry
  const archived = registry?.archivedSessionIds
  if (!Array.isArray(archived)) {
    throw new DeleteRefusal(503, 'registry-unavailable', 'The Workspace registry is unavailable, so nothing can be verified safe to delete.')
  }

  const persistence = ctx.sessionPersistence
  const snapshots = await persistence.list()
  const byId = new Map(snapshots.map((snapshot) => [String(snapshot.header.id), snapshot]))
  // "Already gone" and "not archived" need different answers: a session that is
  // archived but unmaterialized has only a projection-cache record, so both
  // sources decide whether anything still exists for this id.
  const cacheFile = projectionCacheFile(sessionId)
  const hasCache = cacheFile !== undefined && await fileExists(cacheFile)
  if (!byId.has(sessionId) && !hasCache) {
    throw new DeleteRefusal(409, 'session-missing', `Session ${sessionId} is not stored on this machine; it may already have been deleted.`)
  }
  if (!archived.includes(sessionId)) {
    throw new DeleteRefusal(409, 'not-archived', 'Only archived Sessions can be deleted permanently. Archive the conversation first, then delete it.')
  }

  const targets = collectTargets(byId, sessionId)
  await assertTargetsReleased(ctx, targets, options.graceMs ?? AGENT_RELEASE_GRACE_MS)

  const removed = []
  const skipped = []
  for (const id of targets) {
    const snapshot = byId.get(id) ?? await persistence.stat(id)
    const paths = await removeSessionArtifacts(id, snapshot)
    if (paths.length === 0) skipped.push(id)
    else removed.push({ sessionId: id, paths })
  }

  const warnings = []
  for (const id of targets) {
    try {
      await registry.unarchiveSession(id)
      await registry.unpinSession(id)
    } catch (error) {
      warnings.push(`registry cleanup failed for ${id}: ${messageOf(error)}`)
      logWarn(ctx, warnings[warnings.length - 1])
    }
  }

  return { deletedSessionIds: targets, removed, skipped, warnings }
}

/**
 * Refuse while any target still has a live Host Agent, after a short grace that
 * absorbs the gap between an archive and the Agent teardown it starts.
 * @param ctx - Host context.
 * @param ids - Session ids about to be deleted.
 * @param graceMs - maximum wait for the Agents to unload.
 * @throws {DeleteRefusal} naming whether a turn is running or the Session is
 *   merely retained by a window, so the caller can tell the user what to do.
 */
export async function assertTargetsReleased(ctx, ids, graceMs) {
  const deadline = Date.now() + Math.max(0, graceMs)
  for (;;) {
    const live = ids.find((id) => liveAgentOf(ctx, id) !== undefined || liveSessionOf(ctx, id) !== undefined)
    if (live === undefined) return
    if (Date.now() >= deadline) {
      const running = isTurnOpen(ctx, live)
      throw new DeleteRefusal(409, running ? 'session-running' : 'session-retained',
        running
          ? `Session ${live} is still running a turn. Stop that turn first, then delete.`
          : `Session ${live} is still retained by a client (open in a window or kept as a recent view). Close that window or restart DeepSeek Harness, then delete.`)
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, AGENT_RELEASE_POLL_MS))
  }
}

/**
 * Read the Host Agent for one Session when the registry is mounted.
 * @param ctx - Host context.
 * @param sessionId - Session identity.
 * @returns the live Agent, or `undefined`.
 */
function liveAgentOf(ctx, sessionId) {
  try {
    return ctx.get('agents')?.get?.(sessionId)
  } catch {
    return undefined
  }
}

/**
 * Read the store-owned live Session for one identity.
 * @param ctx - Host context.
 * @param sessionId - Session identity.
 * @returns the live Session, or `undefined`.
 */
function liveSessionOf(ctx, sessionId) {
  try {
    return ctx.get('sessions')?.get?.(sessionId)
  } catch {
    return undefined
  }
}

/**
 * Report whether one live Session is inside an open turn.
 * @param ctx - Host context.
 * @param sessionId - Session identity.
 * @returns true when a turn is open; false when idle or unknowable.
 */
function isTurnOpen(ctx, sessionId) {
  try {
    const session = liveSessionOf(ctx, sessionId)
    if (session === undefined) return false
    const boundary = ctx.get('agents')?.turnBoundaryOf?.(session)
    return boundary?.openTurnStartSeq !== null && boundary?.openTurnStartSeq !== undefined
  } catch {
    return false
  }
}

/**
 * Walk subagent descendants of one Session. Forks, side conversations, and
 * rewind children keep their own place in the browser, so they are not deleted.
 * @param byId - every stored Session snapshot, keyed by id.
 * @param rootId - the Session being deleted.
 * @returns the root followed by its subagent descendants, breadth first.
 */
export function collectTargets(byId, rootId) {
  const targets = []
  const seen = new Set()
  const queue = [rootId]
  while (queue.length > 0 && targets.length < MAX_CASCADE_SESSIONS) {
    const id = queue.shift()
    if (typeof id !== 'string' || seen.has(id)) continue
    seen.add(id)
    targets.push(id)
    for (const [childId, snapshot] of byId) {
      if (snapshot?.header?.origin !== 'subagent') continue
      if (String(snapshot.header.parentSession ?? '') !== id) continue
      if (!seen.has(childId)) queue.push(childId)
    }
  }
  return targets
}

/**
 * Remove one Session's on-disk artifacts.
 * @param sessionId - Session id, already validated.
 * @param snapshot - persistence snapshot, or `undefined` when the log never materialized.
 * @returns every removed path, in removal order.
 */
export async function removeSessionArtifacts(sessionId, snapshot) {
  const removed = []
  const locationPath = snapshot?.location?.path
  if (typeof locationPath === 'string' && locationPath !== '') {
    // The backend reports the selected physical generation; every generation
    // and every per-Session side file share that Session-owned directory.
    const sessionDir = dirname(resolve(locationPath))
    await assertSessionDirectory(sessionDir)
    await rm(sessionDir, { recursive: true, force: false })
    removed.push(sessionDir)
  }

  const cacheFile = projectionCacheFile(sessionId)
  if (cacheFile !== undefined) {
    let info
    try {
      info = await stat(cacheFile)
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
    }
    if (info?.isFile() === true) {
      await rm(cacheFile, { force: false })
      removed.push(cacheFile)
    }
  }
  return removed
}

/**
 * Refuse a directory that is not a materialized Session directory, and refuse
 * any target that would remove DSH_HOME or one of its ancestors.
 * @param directory - absolute Session directory candidate.
 */
async function assertSessionDirectory(directory) {
  if (typeof directory !== 'string' || directory === '') {
    throw new DeleteRefusal(500, 'unsafe-path', 'The Session storage location is empty.')
  }
  const target = resolve(directory)
  const home = dshHome()
  if (target === resolve(sep)) {
    throw new DeleteRefusal(500, 'unsafe-path', `Refusing to delete a filesystem root: ${target}`)
  }
  if (target === home || home.startsWith(`${target}${sep}`)) {
    throw new DeleteRefusal(500, 'unsafe-path', `Refusing to delete a directory that contains DSH_HOME: ${target}`)
  }
  const names = await readdir(target)
  if (!names.some((name) => SESSION_LOG_FILE.test(name))) {
    throw new DeleteRefusal(500, 'unsafe-path', `Refusing to delete ${target}: it holds no Session log.`)
  }
}

/**
 * Resolve the projection-cache record that names one Session.
 * @param sessionId - validated Session id.
 * @returns the guarded cache file path.
 */
export function projectionCacheFile(sessionId) {
  const sessions = resolve(dshHome(), ...PROJCACHE_SEGMENTS)
  const file = join(sessions, `${sessionId}.json`)
  if (!file.startsWith(`${sessions}${sep}`)) {
    throw new DeleteRefusal(500, 'unsafe-path', 'The projection-cache path escapes its storage domain.')
  }
  return file
}

/**
 * Report whether one path exists as a regular file.
 * @param file - absolute path.
 * @returns true when the path is a file.
 */
async function fileExists(file) {
  try {
    return (await stat(file)).isFile()
  } catch (error) {
    if (error?.code === 'ENOENT') return false
    throw error
  }
}

/**
 * Read a small JSON envelope from the buffered request body.
 * @param request - admitted Fetch request.
 * @returns the parsed object.
 */
async function readDeleteBody(request) {
  const text = await request.text()
  if (text.length > MAX_DELETE_REQUEST_BYTES) {
    throw new DeleteRefusal(413, 'body-too-large', 'The request body is too large.')
  }
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new DeleteRefusal(400, 'invalid-body', 'The request body is not valid JSON.')
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new DeleteRefusal(400, 'invalid-body', 'The request body must be a JSON object.')
  }
  return parsed
}
