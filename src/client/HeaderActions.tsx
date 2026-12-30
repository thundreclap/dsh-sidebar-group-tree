/** Our two header actions, registered into the official sidebar.workspaces.header.action slot. */
import { Button, IconRefreshOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives/client'

/** Reload the group document from the Host (keeps the existing session list). */
export function ReloadGroupsButton({ t, reloadGroups, busy }) {
  const label = t('refreshGroups')
  return (
    <Tooltip label={label} side="bottom" delayMs={500} portal>
      <Button aria-label={label} disabled={busy} onClick={() => { reloadGroups() }}>
        <IconRefreshOutlineRegular size={16} />
      </Button>
    </Tooltip>
  )
}

/** Reload the whole page (same effect as F5, for group-document/file sync). */
export function ReloadPageButton({ t, busy }) {
  const label = t('reloadPage')
  return (
    <Tooltip label={label} side="bottom" delayMs={500} portal>
      <Button aria-label={label} disabled={busy} onClick={() => { window.location.reload() }}>
        <IconRefreshOutlineRegular size={16} />
      </Button>
    </Tooltip>
  )
}
