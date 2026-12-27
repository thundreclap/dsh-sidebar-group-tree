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
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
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

/** Hard dependencies: the Fetch route carrier plus the official Session/Workspace services. */
export const inject = ['connection', 'sessionController', 'workspaceRegistry']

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
 *
 * Since DSH 0.4 the Workspace registry owns the deletion transaction
 * (`workspaceRegistry.deleteSession`): it stops the deletion set, reserves each
 * Session's write lock, removes stored history with subagent descendants first,
 * and clears the Workspace account, archive and pin references. The route keeps
 * the sidebar's own guard — only already-archived Sessions may be deleted — and
 * maps the registry's coded refusals to the codes the sidebar localizes.
 * @param ctx - Host context carrying the registry.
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
 * Delete one archived Session and its subagent descendants through the official
 * 0.4 `workspaceRegistry.deleteSession` API.
 * @param ctx - Host context carrying the Workspace registry.
 * @param sessionId - the archived Session to delete.
 * @returns the deleted ids, root first; `removed`/`skipped`/`warnings` stay for the response shape.
 * @throws {DeleteRefusal} for every refused request.
 */
export async function deleteArchivedSession(ctx, sessionId) {
  if (typeof sessionId !== 'string' || !SESSION_ID_PATTERN.test(sessionId)) {
    throw new DeleteRefusal(400, 'invalid-session-id', 'Session id is not a valid Session id.')
  }
  const registry = ctx.workspaceRegistry
  const archived = registry?.archivedSessionIds
  if (!Array.isArray(archived)) {
    throw new DeleteRefusal(503, 'registry-unavailable', 'The Workspace registry is unavailable, so nothing can be verified safe to delete.')
  }
  if (typeof registry.deleteSession !== 'function') {
    throw new DeleteRefusal(503, 'delete-unsupported', 'This DSH build has no workspaceRegistry.deleteSession; upgrade DeepSeek Harness to 0.4 or later.')
  }
  if (!archived.includes(sessionId)) {
    throw new DeleteRefusal(409, 'not-archived', 'Only archived Sessions can be deleted permanently. Archive the conversation first, then delete it.')
  }
  try {
    const deleted = await registry.deleteSession(sessionId)
    const deletedSessionIds = Array.isArray(deleted) ? [...deleted] : [sessionId]
    return { deletedSessionIds, removed: [], skipped: [], warnings: [] }
  } catch (error) {
    throw mapDeleteFailure(error)
  }
}

/**
 * Translate the registry's coded deletion refusals into the stable route codes.
 * @param error - failure thrown by workspaceRegistry.deleteSession.
 * @returns a DeleteRefusal carrying the matching HTTP status and code.
 */
function mapDeleteFailure(error) {
  const name = error !== null && typeof error === 'object' && typeof error.name === 'string' ? error.name : ''
  const message = messageOf(error)
  if (name === 'WorkspaceUnknownSessionError') return new DeleteRefusal(409, 'session-missing', message)
  if (name === 'WorkspaceSessionDeleteOriginError') return new DeleteRefusal(409, 'session-subagent', message)
  if (name === 'WorkspaceSessionDeleteUnsupportedError') return new DeleteRefusal(503, 'delete-unsupported', message)
  if (name === 'WorkspaceSessionReleaseTimeoutError' || name === 'SessionAlreadyOwnedError') return new DeleteRefusal(409, 'session-retained', message)
  if (name === 'WorkspaceSessionDeleteFailedError') return new DeleteRefusal(500, 'delete-failed', message)
  return new DeleteRefusal(500, 'internal', message)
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
