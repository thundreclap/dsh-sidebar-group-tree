/** Create / rename / delete dialogs for the group layer, using the official Modal/Button/CSS patterns. */
import { useState } from 'react'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import editCss from '../vendor/ui-workspace/EditProjectDialog.module.css'
import browserCss from '../vendor/ui-workspace/rows/WorkspaceBrowser.module.css'

function NameDialog({ title, submitLabel, initial, onSubmit, onClose, t }) {
  const [name, setName] = useState(initial)
  const [error, setError] = useState('')
  const submit = () => {
    const outcome = onSubmit(name)
    if (outcome !== null && typeof outcome === 'object' && outcome.ok === false) {
      setError(typeof outcome.error === 'string' ? outcome.error : t('nameInvalid'))
      return
    }
    if (outcome === false) {
      setError(t('nameInvalid'))
      return
    }
    onClose()
  }
  return (
    <Modal
      open
      onClose={onClose}
      closeLabel={t('close')}
      className={editCss.dialog}
      title={title}
      footer={(
        <>
          <Button variant="outline" onClick={onClose}>{t('cancel')}</Button>
          <Button variant="primary" onClick={submit}>{submitLabel}</Button>
        </>
      )}
    >
      <input
        className={editCss.nameInput}
        data-modal-autofocus
        value={name}
        maxLength={80}
        aria-label={t('groupNameLabel')}
        onChange={(event) => { setName(event.target.value); if (error !== '') setError('') }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') { event.preventDefault(); submit() }
        }}
      />
      {error !== '' && <div className={editCss.error} role="alert">{error}</div>}
    </Modal>
  )
}

function DeleteDialog({ group, onConfirm, onClose, t }) {
  return (
    <Modal
      open
      onClose={onClose}
      closeLabel={t('close')}
      className={editCss.dialog}
      tone="warning"
      title={t('dialogDeleteTitle')}
      description={t('removeConfirm', { name: group.name })}
      footer={(
        <>
          <Button variant="outline" onClick={onClose}>{t('cancel')}</Button>
          <Button variant="outline" className={browserCss.deleteAction} onClick={onConfirm}>{t('delete')}</Button>
        </>
      )}
    />
  )
}

/**
 * Inline error line for group-store failures, using the official dialog error style.
 * @param {{ message?: string }} props
 */
export function GroupError({ message }) {
  if (typeof message !== 'string' || message === '') return null
  return <div className={browserCss.renameError} role="alert" style={{ padding: '4px 12px 6px', marginTop: 0 }}>{message}</div>
}

/**
 * Render the open group dialog from the group store's UI state.
 * @param {{ ui: object | null, doc: object, actions: any, t: any }} props
 */
export function GroupDialogs({ ui, doc, actions, t }) {
  if (ui === null || ui === undefined || actions === null || actions === undefined) return null
  if (ui.kind === 'create') {
    return (
      <NameDialog
        key={`create:${ui.workspaceId}`}
        title={t('dialogCreateTitle')}
        submitLabel={t('save')}
        initial=""
        t={t}
        onClose={() => actions.closeGroupDialog()}
        onSubmit={(name) => actions.addGroup(ui.workspaceId, name)}
      />
    )
  }
  const group = doc !== null && doc !== undefined && Array.isArray(doc.groups)
    ? doc.groups.find((entry) => entry.id === ui.groupId)
    : undefined
  if (group === undefined) return null
  if (ui.kind === 'rename') {
    return (
      <NameDialog
        key={`rename:${group.id}`}
        title={t('dialogRenameTitle')}
        submitLabel={t('save')}
        initial={group.name}
        t={t}
        onClose={() => actions.closeGroupDialog()}
        onSubmit={(name) => actions.renameGroup(group.id, name)}
      />
    )
  }
  if (ui.kind === 'delete') {
    return (
      <DeleteDialog
        key={`delete:${group.id}`}
        group={group}
        t={t}
        onClose={() => actions.closeGroupDialog()}
        onConfirm={() => actions.removeGroup(group.id)}
      />
    )
  }
  return null
}
