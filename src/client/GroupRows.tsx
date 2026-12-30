/** Group rows rendered inside the official WorkspaceBrowser tree, using the official row markup and CSS. */
import { useId } from 'react'
import clsx from 'clsx'
import { IconChevronDownOutlineRegular, IconChevronRightOutlineRegular, IconTriangleRightFillRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import rowsCss from '../vendor/ui-workspace/rows/Rows.module.css'

/**
 * One named custom group row with the official project-row structure, chevron, context-menu button
 * and right-click gesture.
 * @param {{ group: object, count: number, collapsed: boolean, onToggle: () => void, renderFactorySlot: any, useContextMenu: any, useContextMenuOpener: any, t: any }} props
 */
export function CustomGroupRow({ group, count, collapsed, onToggle, renderFactorySlot, useContextMenu, useContextMenuOpener, t }) {
  const { getTriggerProps } = useContextMenu()
  const menuOpener = useId()
  const menuOpen = useContextMenuOpener((opener) => opener === menuOpener)
  const target = { kind: 'sidebarGroup', value: { groupId: group.id, workspaceId: group.workspaceId, name: group.name } }
  return (
    <div
      className={clsx(rowsCss.projectRow, menuOpen && rowsCss.menuOpen)}
      data-row-key={`custom-group:${group.id}`}
      data-level="group"
      role="treeitem"
      aria-expanded={!collapsed}
      onClick={onToggle}
      {...getTriggerProps(target, undefined, menuOpener)}
    >
      <span className={clsx(rowsCss.slot, rowsCss.folder)}>
        {collapsed ? <IconChevronRightOutlineRegular /> : <IconChevronDownOutlineRegular />}
      </span>
      <span className={clsx(rowsCss.slot, rowsCss.chevron)}>
        <IconTriangleRightFillRegular className={clsx(rowsCss.arrow, !collapsed && rowsCss.arrowOpen)} />
      </span>
      <span className={rowsCss.projectText}>
        <span className={rowsCss.title}>{group.name}</span>
      </span>
      <span className={rowsCss.time}>{count}</span>
      <span className={rowsCss.rowActions}>
        {renderFactorySlot('contextMenu.button', { target, label: t('more'), size: 'row', opener: menuOpener })}
      </span>
    </div>
  )
}

/**
 * The fixed Ungrouped bucket, using the same official project-row markup.
 * @param {{ label: string, count: number, collapsed: boolean, onToggle: () => void, rowKey: string }} props
 */
export function UngroupedGroupRow({ label, count, collapsed, onToggle, rowKey }) {
  return (
    <div
      className={rowsCss.projectRow}
      data-row-key={rowKey}
      data-level="group"
      role="treeitem"
      aria-expanded={!collapsed}
      onClick={onToggle}
    >
      <span className={clsx(rowsCss.slot, rowsCss.folder)}>
        {collapsed ? <IconChevronRightOutlineRegular /> : <IconChevronDownOutlineRegular />}
      </span>
      <span className={clsx(rowsCss.slot, rowsCss.chevron)}>
        <IconTriangleRightFillRegular className={clsx(rowsCss.arrow, !collapsed && rowsCss.arrowOpen)} />
      </span>
      <span className={rowsCss.projectText}>
        <span className={rowsCss.title}>{label}</span>
      </span>
      <span className={rowsCss.time}>{count}</span>
    </div>
  )
}
