/** Group-layer context-menu icons, rendered with the official shared primitives. */
import {
  IconCloseOutlineRegular, IconEditOutlineRegular, IconFolderCloseRegular, IconProjectAddOutlineRegular, IconTrashOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client'

const at = (Icon) => function GroupMenuIcon() { return <Icon size={14} /> }

export const GroupIcon = at(IconFolderCloseRegular)
export const UngroupIcon = at(IconCloseOutlineRegular)
export const NewGroupIcon = at(IconProjectAddOutlineRegular)
export const RenameGroupIcon = at(IconEditOutlineRegular)
export const DeleteGroupIcon = at(IconTrashOutlineRegular)
export const TrashSessionIcon = at(IconTrashOutlineRegular)

/** Icon renderers keyed by the contextMenu.icon key they are registered under. */
export const ICON_COMPONENTS = {
  'sidebar-groups.group': GroupIcon,
  'sidebar-groups.ungroup': UngroupIcon,
  'sidebar-groups.new-group': NewGroupIcon,
  'sidebar-groups.rename-group': RenameGroupIcon,
  'sidebar-groups.delete-group': DeleteGroupIcon,
  'sidebar-groups.delete-session': TrashSessionIcon,
}
