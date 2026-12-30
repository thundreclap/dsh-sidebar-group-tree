import { WorkspaceBrowser } from '../vendor/ui-workspace/rows/WorkspaceBrowser.tsx'
import { CSS_TEXT } from './styles.ts'
import { RELAY_DECLARATIONS, RELAY_SOURCES, RELAY_SLOT, installSlotRelay, installSlotRelays, relayRegistration } from './relay.js'
import { DICTS } from './locales.ts'
import { createGroupStore } from './groups.js'
import { ICON_COMPONENTS } from './icons.tsx'
import { ReloadGroupsButton, ReloadPageButton } from './HeaderActions.tsx'
import {
  UNGROUPED_WORKSPACE, emptyDocument, groupIdForSession, groupNameProblem, groupsForWorkspace, normalizeDocument,
  withAddedGroup, withAssignment, withRenamedGroup, withoutGroup,
} from './groups-core.js'

const NS = 'dsh-sidebar-groups'
const OFFICIAL_WORKSPACE_MODULE = '@deepseek-ai/dsh-client-ui-workspace'
const DELETE_ROUTE = 'api/session.delete'

/** Required client services (official ui-workspace keeps providing overlays and the view store). */
export const inject = ['slots', 'locale', 'contextMenus']

/**
 * Find the official ui-workspace entry that owns the sidebar.workspaces slot's
 * child declarations. Ours is identified by component identity and excluded.
 * @param {any} ctx - browser plugin context.
 * @returns {any} the official StoredEntry, or undefined while it is not registered.
 */
function officialSidebarEntry(ctx) {
  const entries = ctx.slots.entries('sidebar.workspaces')
  return entries.find((entry) => entry.module === OFFICIAL_WORKSPACE_MODULE)
    ?? entries.find((entry) => entry.component !== WorkspaceBrowser && (entry.options?.priority ?? 0) >= 0)
}

/** Workspace account that owns one Session (the ungrouped stand-in when none does). */
function workspaceIdForSession(ctx, sessionId) {
  try {
    const snapshot = ctx.get('workspaces')?.list?.getSnapshot?.()
    const items = Array.isArray(snapshot?.items) ? snapshot.items : []
    const owner = items.find((workspace) => Array.isArray(workspace.sessionIds) && workspace.sessionIds.includes(sessionId))
    return owner === undefined ? UNGROUPED_WORKSPACE : String(owner.workspaceId)
  } catch { return UNGROUPED_WORKSPACE }
}

/** Archived-session membership from the official workspace snapshot. */
function archivedIds(ctx) {
  try {
    const snapshot = ctx.get('workspaces')?.list?.getSnapshot?.()
    return Array.isArray(snapshot?.archivedSessionIds) ? snapshot.archivedSessionIds : []
  } catch { return [] }
}

/** Observed sources for a session-target contribution (group doc, locale, workspace snapshot). */
function sessionObserve(ctx, store) {
  const sources = [store, ctx.locale]
  try {
    const list = ctx.get('workspaces')?.list
    if (list !== undefined && typeof list.subscribe === 'function') sources.push(list)
  } catch { /* the workspace service is optional while menus resolve */ }
  return sources
}

/**
 * Permanently delete one Session through the official archive/unarchive path and the
 * Host's archived-only delete route. Maps Host error codes to localized messages.
 * @param {any} ctx - browser plugin context.
 * @param {(key: string, values?: object) => string} translate - group copy.
 * @param {string} sessionId - target Session.
 * @param {string} title - display title for the confirmation.
 * @param {boolean} archived - whether it is already archived.
 */
async function deleteSession(ctx, translate, sessionId, title, archived) {
  const confirmText = archived === true
    ? translate('deleteConfirm', { title })
    : translate('deleteConfirmActive', { title })
  if (typeof window.confirm === 'function' && !window.confirm(confirmText)) return
  const api = ctx.get('uiWorkspace')
  if (api === undefined || typeof api.archiveSession !== 'function') throw new Error('uiWorkspace service is unavailable')
  try { await api.archiveSession(sessionId, { stopActivity: true }) } catch { /* already archived, or the stop cannot start; the Host checks again */ }
  let response
  try {
    response = await fetch(DELETE_ROUTE, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ sessionId }),
    })
  } catch { throw new Error(translate('deleteFailed', { message: 'network' })) }
  let payload = null
  try { payload = await response.json() } catch { /* fall through */ }
  if (!response.ok) {
    const code = payload && payload.error && typeof payload.error.code === 'string' ? payload.error.code : `HTTP ${response.status}`
    const key = code === 'session-missing'
      ? 'errMissing'
      : code === 'session-retained' || code === 'session-active'
        ? 'errRetained'
        : code === 'session-running'
          ? 'errBusy'
          : code === 'not-archived'
            ? 'errNotArchived'
            : code === 'session-subagent'
              ? 'errSubagent'
              : code === 'delete-unsupported'
                ? 'errDeleteUnsupported'
                : 'deleteFailed'
    throw new Error(translate(key, { code, message: code }))
  }
  try { await ctx.get('sessions')?.refresh?.() } catch { /* the list re-streams on its own */ }
}

/**
 * Register our context-menu contributions: group assignment, new group, group
 * rename/delete, and the plugin's permanent Session delete.
 * @param {any} ctx - browser plugin context.
 * @param {any} store - the group store.
 * @param {(key: string, values?: object) => string} translate - group copy.
 */
function registerGroupMenus(ctx, store, translate) {
  ctx.effect(() => ctx.contextMenus.register({
    id: 'sidebar-groups.assign',
    target: 'session',
    order: 500,
    observe: () => sessionObserve(ctx, store),
    resolve: (target) => {
      const doc = store.getSnapshot().doc
      if (doc === null || doc === undefined) return []
      const workspaceId = workspaceIdForSession(ctx, target.sessionId)
      const groups = groupsForWorkspace(doc, workspaceId)
      const assignedGroupId = groupIdForSession(doc, target.sessionId, workspaceId)
      const actions = []
      for (const group of groups) {
        actions.push({
          id: `assign:${group.id}`,
          label: translate('fileInto', { name: group.name }),
          icon: { key: 'sidebar-groups.group' },
          run: () => { store.assign(target.sessionId, group.id) },
        })
      }
      if (assignedGroupId !== undefined) {
        actions.push({
          id: 'clear',
          label: translate('clearGroup'),
          icon: { key: 'sidebar-groups.ungroup' },
          run: () => { store.assign(target.sessionId, '') },
        })
      }
      if (actions.length > 0) actions[0].separatorBefore = true
      return actions
    },
  }), 'sidebar-groups: session menu')

  ctx.effect(() => ctx.contextMenus.register({
    id: 'sidebar-groups.new-group',
    target: 'workspace',
    order: 50,
    observe: () => [store, ctx.locale],
    resolve: (target) => [{
      id: 'new-group',
      label: translate('newGroup'),
      icon: { key: 'sidebar-groups.new-group' },
      run: () => { store.openCreateGroup(target.workspaceId) },
    }],
  }), 'sidebar-groups: workspace menu')

  ctx.effect(() => ctx.contextMenus.register({
    id: 'sidebar-groups.group',
    target: 'sidebarGroup',
    order: 100,
    observe: () => [store, ctx.locale],
    resolve: (target) => {
      const group = store.getSnapshot().doc.groups.find((entry) => entry.id === target.groupId)
      if (group === undefined) return []
      return [
        { id: 'rename', label: translate('rename'), icon: { key: 'sidebar-groups.rename-group' }, run: () => { store.openRenameGroup(group.id) } },
        { id: 'delete', label: translate('remove'), icon: { key: 'sidebar-groups.delete-group' }, danger: true, separatorBefore: true, run: () => { store.openDeleteGroup(group.id) } },
      ]
    },
  }), 'sidebar-groups: group menu')

  ctx.effect(() => ctx.contextMenus.register({
    id: 'sidebar-groups.delete-session',
    target: 'session',
    order: 700,
    observe: () => sessionObserve(ctx, store),
    resolve: (target) => {
      const archived = archivedIds(ctx).includes(target.sessionId)
      return [{
        id: 'delete',
        label: translate(archived ? 'deleteSession' : 'archiveDelete'),
        icon: { key: 'sidebar-groups.delete-session' },
        danger: true,
        separatorBefore: true,
        failureLabel: translate('deleteHint'),
        run: async () => {
          try {
            await deleteSession(ctx, translate, target.sessionId, target.displayTitle, archived)
          } catch (cause) {
            const message = cause instanceof Error ? cause.message : String(cause)
            try {
              ctx.contextMenus.notify(translate('actionFailed', { message }), false)
            } catch {
              throw cause
            }
          }
        },
      }]
    },
  }), 'sidebar-groups: delete session menu')
}

/** Register refresh-groups and reload-page buttons into the official sidebar header slot. */
function registerHeaderActions(ctx, groupStore) {
  ctx.slots.inject('sidebar.workspaces.header.action', () => {
    const disposers = [
      ctx.slots.register({
        name: 'sidebar.workspaces.header.action',
        id: 'sidebar-groups.reload-groups',
        order: 900,
        locale: NS,
        inject: () => ({ reloadGroups: () => { void groupStore.reload() } }),
      }, ReloadGroupsButton),
      ctx.slots.register({
        name: 'sidebar.workspaces.header.action',
        id: 'sidebar-groups.reload-page',
        order: 910,
        locale: NS,
      }, ReloadPageButton),
    ]
    return () => { for (const dispose of disposers) { try { dispose() } catch { /* already withdrawn */ } } }
  })
}

/** Register the small line icons our context-menu actions name. */
function registerMenuIcons(ctx) {
  ctx.slots.inject('contextMenu.icon', () => {
    const disposers = []
    for (const [key, Icon] of Object.entries(ICON_COMPONENTS)) {
      disposers.push(ctx.slots.register({ name: 'contextMenu.icon', key }, Icon))
    }
    return () => { for (const dispose of disposers) { try { dispose() } catch { /* already withdrawn */ } } }
  })
}

/**
 * Register the modified official WorkspaceBrowser as the lower-priority occupant,
 * reusing the official entry's inject face, store and locale; its six child slots
 * are relayed into our own declared slots. Re-runs when the official entry is replaced.
 * @param {any} ctx - browser plugin context.
 * @param {any} groupStore - grouping store.
 * @param {(key: string, values?: object) => string} translate - group copy.
 */
function installOfficialBrowser(ctx, groupStore, translate) {
  let installed = null
  let reconciling = false
  const disposeInstalled = () => {
    const current = installed
    installed = null
    if (current === null) return
    try { current.stopRelays() } catch { /* already withdrawn */ }
    try { current.disposeOccupant() } catch { /* already withdrawn */ }
  }
  const reconcile = () => {
    if (reconciling) return
    reconciling = true
    try {
      const official = officialSidebarEntry(ctx)
      if (installed !== null && installed.officialEntry === official) return
      disposeInstalled()
      if (official === undefined || typeof official.inject !== 'function') return
      const disposeOccupant = ctx.slots.register({
        name: 'sidebar.workspaces',
        priority: -1,
        locale: official.locale,
        store: official.store,
        children: RELAY_DECLARATIONS,
        inject: () => {
          const face = official.inject() ?? {}
          return {
            ...face,
            hooks: { ...(face.hooks ?? {}), groups: groupStore },
            groupActions: groupStore,
            groupT: translate,
          }
        },
      }, WorkspaceBrowser)
      const stopRelays = installSlotRelays(ctx)
      installed = { officialEntry: official, disposeOccupant, stopRelays }
    } finally {
      reconciling = false
    }
  }
  ctx.effect(() => {
    let off = () => {}
    try {
      if (typeof ctx.on === 'function') {
        const handle = ctx.on('slots/changed', (key) => { if (key === 'sidebar.workspaces') reconcile() })
        if (typeof handle === 'function') off = handle
        else if (handle !== null && typeof handle === 'object' && typeof handle.dispose === 'function') off = () => handle.dispose()
      }
    } catch { off = () => {} }
    reconcile()
    return () => {
      try { off() } catch { /* already withdrawn */ }
      disposeInstalled()
    }
  }, 'sidebar-groups: official sidebar browser')
}

/**
 * Mount styles, group store, menus, and the official-based sidebar browser occupant.
 * @param {any} ctx - browser plugin context.
 */
export function apply(ctx) {
  if (typeof document === 'undefined') return
  const style = document.createElement('style')
  style.dataset.plugin = NS
  style.textContent = CSS_TEXT
  document.head.appendChild(style)
  ctx.effect(() => () => { style.remove() }, 'sidebar-groups: owned styles')
  ctx.effect(() => {
    const disposers = Object.entries(DICTS).map(([locale, dict]) => ctx.locale.register(NS, locale, dict))
    return () => { for (const dispose of disposers.reverse()) dispose() }
  }, 'sidebar-groups: dictionaries')
  const translate = ctx.locale.bind(NS)
  const groupStore = createGroupStore({ translate })
  void groupStore.load()
  registerHeaderActions(ctx, groupStore)
  registerMenuIcons(ctx)
  registerGroupMenus(ctx, groupStore, translate)
  installOfficialBrowser(ctx, groupStore, translate)
}

export const __testing = {
  RELAY_SLOT,
  RELAY_DECLARATIONS,
  RELAY_SOURCES,
  relayRegistration,
  installSlotRelay,
  installSlotRelays,
  emptyDocument,
  normalizeDocument,
  withAddedGroup,
  withRenamedGroup,
  withoutGroup,
  withAssignment,
  groupNameProblem,
  groupsForWorkspace,
  groupIdForSession,
}
