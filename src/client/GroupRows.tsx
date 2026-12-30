/** Group rows rendered inside the official WorkspaceBrowser tree. */
import { IconFolderCloseRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import css from './groups.module.css'

/**
 * One named custom group row with its official context-menu button and right-click gesture.
 * @param {{ group: object, count: number, collapsed: boolean, onToggle: () => void, renderFactorySlot: any, useContextMenu: any, t: any }} props
 */
export function CustomGroupRow({ group, count, collapsed, onToggle, renderFactorySlot, useContextMenu, t }) {
  const { getTriggerProps } = useContextMenu()
  const target = { kind: 'sidebarGroup', value: { groupId: group.id, workspaceId: group.workspaceId, name: group.name } }
  return (
    <div
      className={css.groupRow}
      data-row-key={`custom-group:${group.id}`}
      data-level="group"
      onClick={onToggle}
      {...getTriggerProps(target)}
    >
      <button
        type="button"
        className={css.chevron}
        aria-label={group.name}
        aria-expanded={!collapsed}
        onClick={(event) => { event.stopPropagation(); onToggle() }}
      >
        {collapsed ? '▶' : '▼'}
      </button>
      <span className={css.groupGlyph}><IconFolderCloseRegular size={16} /></span>
      <span className={css.groupTitle}>{group.name}</span>
      <span className={css.groupCount}>{count}</span>
      <span className={css.groupActions}>
        {renderFactorySlot('contextMenu.button', { target, label: t('more'), size: 'row' })}
      </span>
    </div>
  )
}

/**
 * The fixed Ungrouped bucket shown while a Workspace has custom groups and unassigned Sessions.
 * @param {{ label: string, count: number, collapsed: boolean, onToggle: () => void, rowKey: string }} props
 */
export function UngroupedGroupRow({ label, count, collapsed, onToggle, rowKey }) {
  return (
    <div className={`${css.groupRow} ${css.bucketRow}`} data-row-key={rowKey} data-level="group" onClick={onToggle}>
      <button
        type="button"
        className={css.chevron}
        aria-label={label}
        aria-expanded={!collapsed}
        onClick={(event) => { event.stopPropagation(); onToggle() }}
      >
        {collapsed ? '▶' : '▼'}
      </button>
      <span className={css.groupGlyph}><IconFolderCloseRegular size={16} /></span>
      <span className={css.groupTitle}>{label}</span>
      <span className={css.groupCount}>{count}</span>
    </div>
  )
}
