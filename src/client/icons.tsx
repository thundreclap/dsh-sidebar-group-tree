/** Small line icons for group-layer context-menu actions (14 px, currentColor). */
const base = { viewBox: '0 0 16 16', width: 14, height: 14, 'aria-hidden': true, focusable: 'false', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' }

function Svg({ paths }) {
  return <svg {...base}>{paths.map((d, index) => <path key={index} d={d} />)}</svg>
}

export function GroupIcon() { return <Svg paths={['M2.5 5h4l1 1.2h6v6.3h-11z']} /> }
export function UngroupIcon() { return <Svg paths={['M2.5 5h4l1 1.2h6v6.3h-11z', 'M6 9.6h4']} /> }
export function NewGroupIcon() { return <Svg paths={['M2.5 5h4l1 1.2h6v6.3h-11z', 'M8 8v3.2', 'M6.4 9.6h3.2']} /> }
export function DeleteGroupIcon() { return <Svg paths={['M3.5 4.5h9', 'M6 4.5V3h4v1.5', 'M4.5 4.5l.8 8h5.4l.8-8']} /> }
export function TrashSessionIcon() { return <Svg paths={['M3.5 4.5h9', 'M6 4.5V3h4v1.5', 'M4.5 4.5l.8 8h5.4l.8-8']} /> }

/** Icon renderers keyed by the contextMenu.icon key they are registered under. */
export const ICON_COMPONENTS = {
  'sidebar-groups.group': GroupIcon,
  'sidebar-groups.ungroup': UngroupIcon,
  'sidebar-groups.new-group': NewGroupIcon,
  'sidebar-groups.delete-group': DeleteGroupIcon,
  'sidebar-groups.delete-session': TrashSessionIcon,
}
