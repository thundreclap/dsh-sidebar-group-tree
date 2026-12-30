/** Pure grouping-plan helpers (no React/official imports): partition official visible sessions into custom groups. */
import { groupsForWorkspace, UNGROUPED_WORKSPACE } from './groups-core.js'

/**
 * Group the Sessions of one official Workspace group into our named groups.
 * @param {object | null | undefined} groupState - group store snapshot (`{ doc }`).
 * @param {string | undefined} workspaceId - official Workspace id (undefined for the ungrouped bucket).
 * @param {readonly object[]} visibleSessions - official visible session nodes after watermark.
 * @param {readonly object[]} allSessions - official visible sessions for counts (including watermark-hidden rows).
 * @param {Readonly<Record<string, boolean>>} collapsedGroups - page-local collapse state.
 * @param {boolean} expanded - whether the parent official Workspace group is expanded.
 * @returns {object | null} plan, or null when the parent is collapsed or the Workspace has no custom groups.
 */
export function planCustomGroups(groupState, workspaceId, visibleSessions, allSessions, collapsedGroups, expanded) {
  if (expanded !== true) return null
  const doc = groupState !== null && typeof groupState === 'object' ? groupState.doc : null
  const accountKey = workspaceId ?? UNGROUPED_WORKSPACE
  const groups = groupsForWorkspace(doc, accountKey)
  if (groups.length === 0) return null
  const assignments = doc.assignments !== null && typeof doc.assignments === 'object' ? doc.assignments : {}
  const buckets = new Map(groups.map((group) => [group.id, []]))
  const unassigned = []
  for (const node of visibleSessions) {
    const bucket = buckets.get(assignments[node.id])
    if (bucket === undefined) unassigned.push(node)
    else bucket.push(node)
  }
  const counts = new Map(groups.map((group) => [group.id, 0]))
  let unassignedCount = 0
  for (const node of allSessions) {
    const key = sessionGroupKey(groupState, workspaceId, node.id)
    if (key === '') unassignedCount += 1
    else counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const ungroupedKey = `__ungrouped__:${accountKey}`
  return {
    accountKey,
    groups: groups.map((group) => ({
      group,
      rows: buckets.get(group.id) ?? [],
      count: counts.get(group.id) ?? 0,
      collapsed: collapsedGroups[group.id] === true,
    })),
    unassigned,
    unassignedCount,
    ungroupedKey,
    ungroupedCollapsed: collapsedGroups[ungroupedKey] === true,
  }
}

/**
 * Next page-local custom-group collapse state when the current/revealed Session changes.
 * Mirrors the official Workspace behavior: an explicit user collapse is kept, the current
 * Session's group auto-expands only while it has no explicit state, and a reveal request
 * forces its group open.
 * @param {Readonly<Record<string, boolean>>} previous - current collapse state.
 * @param {string | undefined} currentGroupId - custom group holding the current Session.
 * @param {string | undefined} revealGroupId - custom group holding the Session to reveal.
 * @returns {Readonly<Record<string, boolean>>} next state (same reference when unchanged).
 */
export function nextCustomGroupCollapse(previous, currentGroupId, revealGroupId) {
  let next = previous
  if (typeof currentGroupId === 'string' && !Object.prototype.hasOwnProperty.call(next, currentGroupId)) {
    next = { ...next, [currentGroupId]: false }
  }
  if (typeof revealGroupId === 'string' && next[revealGroupId] === true) {
    next = { ...next, [revealGroupId]: false }
  }
  return next
}

/**
 * The custom group id owning one Session inside one Workspace account, or '' when ungrouped.
 * @param {object | null | undefined} groupState - group store snapshot.
 * @param {string | undefined} workspaceId - official Workspace id.
 * @param {string} sessionId - Session id.
 * @returns {string} group id, or ''.
 */
export function sessionGroupKey(groupState, workspaceId, sessionId) {
  const doc = groupState !== null && typeof groupState === 'object' ? groupState.doc : null
  const accountKey = workspaceId ?? UNGROUPED_WORKSPACE
  const assigned = doc !== null && doc !== undefined && doc.assignments !== null && typeof doc.assignments === 'object'
    ? doc.assignments[sessionId]
    : undefined
  if (typeof assigned !== 'string') return ''
  const group = Array.isArray(doc.groups) ? doc.groups.find((entry) => entry.id === assigned) : undefined
  return group !== undefined && group.workspaceId === accountKey ? assigned : ''
}
