/** Pure grouping-document helpers shared by the client store and tests. */

/** Group name limit shared with the Host route. */
export const MAX_GROUP_NAME = 80
/** Workspace id stand-in for Sessions outside every Workspace. */
export const UNGROUPED_WORKSPACE = '__unassigned__'

/** The empty grouping document. */
export function emptyDocument() {
  return { version: 1, revision: 0, groups: [], assignments: {}, preferences: {} }
}

/**
 * Tolerantly normalize a Host document.
 * @param {unknown} input - untrusted value.
 * @returns {object} a document safe to render.
 */
export function normalizeDocument(input) {
  const source = input !== null && typeof input === 'object' && !Array.isArray(input) ? input : {}
  const groups = []
  const ids = new Set()
  for (const raw of Array.isArray(source.groups) ? source.groups : []) {
    if (raw === null || typeof raw !== 'object') continue
    if (typeof raw.id !== 'string' || raw.id === '' || ids.has(raw.id)) continue
    if (typeof raw.workspaceId !== 'string' || raw.workspaceId === '') continue
    if (typeof raw.name !== 'string' || raw.name.trim() === '') continue
    ids.add(raw.id)
    groups.push({
      id: raw.id,
      workspaceId: raw.workspaceId,
      name: raw.name.trim().slice(0, MAX_GROUP_NAME),
      order: Number.isFinite(raw.order) ? raw.order : groups.length,
    })
  }
  const assignments = {}
  const rawAssignments = source.assignments !== null && typeof source.assignments === 'object' && !Array.isArray(source.assignments)
    ? source.assignments
    : {}
  for (const [sessionId, groupId] of Object.entries(rawAssignments)) {
    if (typeof groupId !== 'string' || !ids.has(groupId)) continue
    assignments[sessionId] = groupId
  }
  const preferences = {}
  const rawPreferences = source.preferences !== null && typeof source.preferences === 'object' && !Array.isArray(source.preferences)
    ? source.preferences
    : {}
  if (typeof rawPreferences.showArchived === 'boolean') preferences.showArchived = rawPreferences.showArchived
  return { version: 1, revision: 0, groups, assignments, preferences }
}

/** @returns {string} a safe random group id. */
export function makeGroupId() {
  return `g-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/**
 * Validate a group name inside one Workspace.
 * @param {object} doc - current document.
 * @param {string} workspaceId - owning Workspace.
 * @param {string} name - proposed name.
 * @param {string | null} exceptId - group being renamed, excluded from the duplicate check.
 * @returns {'empty' | 'tooLong' | 'duplicate' | null} problem, if any.
 */
export function groupNameProblem(doc, workspaceId, name, exceptId = null) {
  const trimmed = typeof name === 'string' ? name.trim() : ''
  if (trimmed === '') return 'empty'
  if (trimmed.length > MAX_GROUP_NAME) return 'tooLong'
  if (doc.groups.some((group) => group.id !== exceptId && group.workspaceId === workspaceId && group.name === trimmed)) return 'duplicate'
  return null
}

/**
 * Add one group inside a Workspace.
 * @param {object} doc - current document.
 * @param {string} workspaceId - owning Workspace.
 * @param {string} name - group name.
 * @returns {object | undefined} next document, or undefined when invalid.
 */
export function withAddedGroup(doc, workspaceId, name) {
  if (groupNameProblem(doc, workspaceId, name) !== null) return undefined
  const trimmed = name.trim()
  const order = doc.groups.reduce((value, group) => Math.max(value, group.order), 0) + 1
  return { ...doc, groups: [...doc.groups, { id: makeGroupId(), workspaceId, name: trimmed, order }] }
}

/**
 * Rename one group.
 * @param {object} doc - document.
 * @param {string} groupId - target group.
 * @param {string} name - new name.
 * @returns {object | undefined} next document, or undefined when invalid.
 */
export function withRenamedGroup(doc, groupId, name) {
  const target = doc.groups.find((group) => group.id === groupId)
  if (target === undefined) return undefined
  if (groupNameProblem(doc, target.workspaceId, name, groupId) !== null) return undefined
  const trimmed = name.trim()
  return { ...doc, groups: doc.groups.map((group) => (group.id === groupId ? { ...group, name: trimmed } : group)) }
}

/**
 * Remove one group and its assignments.
 * @param {object} doc - document.
 * @param {string} groupId - target group.
 * @returns {object} next document.
 */
export function withoutGroup(doc, groupId) {
  const assignments = {}
  for (const [sessionId, value] of Object.entries(doc.assignments)) {
    if (value !== groupId) assignments[sessionId] = value
  }
  return { ...doc, groups: doc.groups.filter((group) => group.id !== groupId), assignments }
}

/**
 * Assign one Session to a group, or clear its assignment.
 * @param {object} doc - document.
 * @param {string} sessionId - target Session.
 * @param {string} groupId - group id, or empty string.
 * @returns {object} next document.
 */
export function withAssignment(doc, sessionId, groupId) {
  const assignments = { ...doc.assignments }
  const group = doc.groups.find((entry) => entry.id === groupId)
  if (groupId === '' || group === undefined) delete assignments[sessionId]
  else assignments[sessionId] = groupId
  return { ...doc, assignments }
}

/**
 * Sorted groups of one Workspace account (real Workspace id or the ungrouped stand-in).
 * @param {object | null | undefined} doc - grouping document.
 * @param {string} workspaceId - owning Workspace account.
 * @returns {Array<object>} ordered groups.
 */
export function groupsForWorkspace(doc, workspaceId) {
  if (doc === null || doc === undefined || !Array.isArray(doc.groups)) return []
  return doc.groups.filter((group) => group.workspaceId === workspaceId)
    .sort((left, right) => left.order - right.order || left.name.localeCompare(right.name))
}

/**
 * Whether a Session assignment points at a group of the given Workspace account.
 * @param {object | null | undefined} doc - grouping document.
 * @param {string} sessionId - Session id.
 * @param {string} workspaceId - owning Workspace account.
 * @returns {string | undefined} group id when the assignment is valid for this account.
 */
export function groupIdForSession(doc, sessionId, workspaceId) {
  if (doc === null || doc === undefined || doc.assignments === null || typeof doc.assignments !== 'object') return undefined
  const groupId = doc.assignments[sessionId]
  if (typeof groupId !== 'string') return undefined
  const group = Array.isArray(doc.groups) ? doc.groups.find((entry) => entry.id === groupId) : undefined
  return group !== undefined && group.workspaceId === workspaceId ? groupId : undefined
}
