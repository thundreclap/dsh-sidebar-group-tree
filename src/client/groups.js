/** Client-owned grouping document store: Host Fetch reads/writes plus dialog UI state. */
import {
  emptyDocument, groupNameProblem, normalizeDocument, withAddedGroup, withAssignment,
  withRenamedGroup, withoutGroup,
} from './groups-core.js'

const GROUPS_ROUTE = 'api/sidebar-groups'

/**
 * Create the grouping store for one plugin lifetime.
 * @param {{ translate: (key: string, values?: object) => string, fetchImpl?: typeof fetch }} options
 *   translate resolves group copy; fetchImpl is injectable for tests.
 * @returns {object} store: ObservableSnapshot + load/mutation/dialog methods.
 */
export function createGroupStore({ translate, fetchImpl = (...args) => fetch(...args) }) {
  let state = { doc: emptyDocument(), loading: true, error: '', ui: null }
  const listeners = new Set()
  const emit = () => {
    for (const listener of [...listeners]) {
      try { listener() } catch { /* one listener must not block the rest */ }
    }
  }
  const setState = (patch) => { state = { ...state, ...patch }; emit() }
  const getSnapshot = () => state
  const subscribe = (listener) => { listeners.add(listener); return () => { listeners.delete(listener) } }

  const saveDocument = (doc) => Promise.resolve().then(() => fetchImpl(GROUPS_ROUTE, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({
      groups: doc.groups,
      assignments: doc.assignments,
      preferences: doc.preferences !== null && typeof doc.preferences === 'object' ? doc.preferences : {},
      revision: doc.revision,
    }),
  })).then(async (response) => {
    let payload = null
    try { payload = await response.json() } catch { /* fall through */ }
    if (!response.ok || payload === null || payload.ok !== true) {
      const message = payload && payload.error && typeof payload.error.message === 'string' ? payload.error.message : `HTTP ${response.status}`
      throw new Error(message)
    }
    return normalizeDocument(payload.doc)
  })

  const load = (options = {}) => Promise.resolve().then(() => fetchImpl(GROUPS_ROUTE, {
    method: 'GET',
    credentials: 'same-origin',
  })).then(async (response) => {
    let payload = null
    try { payload = await response.json() } catch { /* fall through */ }
    if (!response.ok || payload === null || payload.ok !== true) {
      const message = payload && payload.error && typeof payload.error.message === 'string' ? payload.error.message : `HTTP ${response.status}`
      throw new Error(message)
    }
    const doc = normalizeDocument(payload.doc)
    const warnings = Array.isArray(payload.warnings) ? payload.warnings.filter((entry) => typeof entry === 'string') : []
    setState({ doc, loading: false, ...(options.keepError === true ? {} : { error: warnings.length > 0 ? warnings.join(' · ') : '' }) })
    return doc
  }).catch((cause) => {
    setState({ loading: false, error: translate('loadFailed', { message: cause instanceof Error ? cause.message : String(cause) }) })
  })

  const persist = (next) => {
    if (next === undefined) return false
    setState({ doc: next, error: '' })
    void saveDocument(next).then((confirmed) => {
      setState({ doc: confirmed })
    }).catch((cause) => {
      setState({ error: translate('actionFailed', { message: cause instanceof Error ? cause.message : String(cause) }) })
      void load({ keepError: true })
    })
    return true
  }

  const nameError = (problem) => translate(problem === 'duplicate' ? 'nameTaken' : 'nameInvalid')

  return {
    getSnapshot,
    subscribe,
    load,
    reload: load,
    /**
     * Create a group inside a Workspace.
     * @param {string} workspaceId - owning Workspace account.
     * @param {string} name - proposed group name.
     * @returns {{ ok: boolean, error?: string }} validation outcome.
     */
    addGroup(workspaceId, name) {
      const problem = groupNameProblem(state.doc, workspaceId, name)
      if (problem !== null) return { ok: false, error: nameError(problem) }
      const next = withAddedGroup(state.doc, workspaceId, name)
      if (!persist(next)) return { ok: false, error: translate('nameInvalid') }
      return { ok: true }
    },
    /**
     * Rename one group.
     * @param {string} groupId - target group.
     * @param {string} name - new name.
     * @returns {{ ok: boolean, error?: string }} validation outcome.
     */
    renameGroup(groupId, name) {
      const target = state.doc.groups.find((group) => group.id === groupId)
      if (target === undefined) return { ok: false, error: translate('nameInvalid') }
      const problem = groupNameProblem(state.doc, target.workspaceId, name, groupId)
      if (problem !== null) return { ok: false, error: nameError(problem) }
      const next = withRenamedGroup(state.doc, groupId, name)
      if (!persist(next)) return { ok: false, error: translate('nameInvalid') }
      return { ok: true }
    },
    /**
     * Delete one group; its Sessions become ungrouped.
     * @param {string} groupId - target group.
     */
    removeGroup(groupId) {
      persist(withoutGroup(state.doc, groupId))
      setState({ ui: null })
    },
    /**
     * Assign one Session to a group, or clear its assignment.
     * @param {string} sessionId - target Session.
     * @param {string} groupId - group id, or empty string.
     */
    assign(sessionId, groupId) {
      if (groupId !== '' && !state.doc.groups.some((group) => group.id === groupId)) return
      persist(withAssignment(state.doc, sessionId, groupId))
    },
    /** Open the new-group dialog for one Workspace. @param {string} workspaceId - owning Workspace. */
    openCreateGroup(workspaceId) { setState({ ui: { kind: 'create', workspaceId } }) },
    /** Open the rename dialog. @param {string} groupId - target group. */
    openRenameGroup(groupId) { setState({ ui: { kind: 'rename', groupId } }) },
    /** Open the delete confirmation. @param {string} groupId - target group. */
    openDeleteGroup(groupId) { setState({ ui: { kind: 'delete', groupId } }) },
    /** Close the open group dialog. */
    closeGroupDialog() { if (state.ui !== null) setState({ ui: null }) },
  }
}
