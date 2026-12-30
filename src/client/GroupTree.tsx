/** Group rows inside the official SessionTree: React wiring over group-tree-core.js. */
import { Fragment, useEffect, useState } from 'react'
import { CustomGroupRow, UngroupedGroupRow } from './GroupRows.tsx'
import { planCustomGroups, sessionGroupKey } from './group-tree-core.js'

export { sessionGroupKey }

/**
 * Page-local custom-group collapse state. Expands the group holding the current or revealed
 * Session so a collapsed group never hides the row the browser wants to show.
 * @param {object | null} groupState - group store snapshot.
 * @param {string | undefined} current - current Session id.
 * @param {string | undefined} revealSessionId - Session id to reveal, if any.
 * @returns {[Readonly<Record<string, boolean>>, Function]} collapse state and updater.
 */
export function useCustomGroupCollapse(groupState, current, revealSessionId) {
  const [collapsedCustomGroups, setCollapsedCustomGroups] = useState({})
  const doc = groupState?.doc ?? null
  useEffect(() => {
    const assignments = doc !== null && doc.assignments !== null && typeof doc.assignments === 'object' ? doc.assignments : null
    if (assignments === null) return
    for (const sessionId of [current, revealSessionId]) {
      if (sessionId === undefined) continue
      const groupId = assignments[sessionId]
      if (typeof groupId === 'string' && collapsedCustomGroups[groupId] === true) {
        setCollapsedCustomGroups((previous) => previous[groupId] === true ? { ...previous, [groupId]: false } : previous)
      }
    }
  }, [current, revealSessionId, doc, collapsedCustomGroups])
  return [collapsedCustomGroups, setCollapsedCustomGroups]
}

/**
 * Build the custom group rows for one expanded official Workspace group, plus the row-key order
 * the official AnimatedRows needs. Returns null when the parent is collapsed or has no groups.
 * @param {{ expanded: boolean, groupState: any, workspaceId: string | undefined, groupKey: string, visibleSessions: readonly any[], allSessions: readonly any[], collapsedCustomGroups: Readonly<Record<string, boolean>>, setCollapsedCustomGroups: Function, renderSessionRow: (node: any) => any, renderFactorySlot: any, useContextMenu: any, useContextMenuOpener: any, t: any }} args
 * @returns {{ rowKeys: string[], node: any } | null} rendered rows and their keys.
 */
export function buildCustomGroupRows({
  expanded, groupState, workspaceId, groupKey, visibleSessions, allSessions, collapsedCustomGroups,
  setCollapsedCustomGroups, renderSessionRow, renderFactorySlot, useContextMenu, useContextMenuOpener, t,
}) {
  const plan = planCustomGroups(groupState, workspaceId, visibleSessions, allSessions, collapsedCustomGroups, expanded)
  if (plan === null) return null
  const rowKeys = []
  const toggle = (key) => setCollapsedCustomGroups((previous) => ({ ...previous, [key]: previous[key] !== true }))
  const sections = plan.groups.map((entry) => {
    rowKeys.push(`custom-group:${entry.group.id}`)
    if (!entry.collapsed) for (const node of entry.rows) rowKeys.push(`session:${node.id}`)
    return (
      <Fragment key={`custom-group:${entry.group.id}`}>
        <CustomGroupRow
          group={entry.group}
          count={entry.count}
          collapsed={entry.collapsed}
          onToggle={() => toggle(entry.group.id)}
          renderFactorySlot={renderFactorySlot}
          useContextMenu={useContextMenu}
          useContextMenuOpener={useContextMenuOpener}
          t={t}
        />
        {entry.collapsed ? null : entry.rows.map(renderSessionRow)}
      </Fragment>
    )
  })
  if (plan.unassignedCount > 0) {
    rowKeys.push(`custom-ungrouped:${groupKey}`)
    if (!plan.ungroupedCollapsed) for (const node of plan.unassigned) rowKeys.push(`session:${node.id}`)
    sections.push(
      <Fragment key={`custom-ungrouped:${groupKey}`}>
        <UngroupedGroupRow
          label={t('ungrouped')}
          count={plan.unassignedCount}
          collapsed={plan.ungroupedCollapsed}
          rowKey={`custom-ungrouped:${groupKey}`}
          onToggle={() => toggle(plan.ungroupedKey)}
        />
        {plan.ungroupedCollapsed ? null : plan.unassigned.map(renderSessionRow)}
      </Fragment>,
    )
  }
  return { rowKeys, node: <>{sections}</> }
}
