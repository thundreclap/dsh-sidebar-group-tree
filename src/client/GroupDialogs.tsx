/** Create / rename / delete dialogs for the group layer, over the shared Modal and Button primitives. */
import { useState } from 'react'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import css from './groups.module.css'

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
      title={title}
      footer={(
        <>
          <Button variant="outline" onClick={onClose}>{t('cancel')}</Button>
          <Button onClick={submit}>{submitLabel}</Button>
        </>
      )}
    >
      <label className={css.field}>
        <span className={css.fieldLabel}>{t('groupNameLabel')}</span>
        <input
          className={css.input}
          autoFocus
          value={name}
          maxLength={80}
          aria-label={t('groupNameLabel')}
          onChange={(event) => { setName(event.target.value); if (error !== '') setError('') }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') { event.preventDefault(); submit() }
            else if (event.key === 'Escape') { onClose() }
          }}
        />
      </label>
      {error !== '' && <div className={css.dialogError} role="alert">{error}</div>}
    </Modal>
  )
}

function DeleteDialog({ group, onConfirm, onClose, t }) {
  return (
    <Modal
      open
      onClose={onClose}
      closeLabel={t('close')}
      tone="warning"
      title={t('dialogDeleteTitle')}
      description={t('removeConfirm', { name: group.name })}
      footer={(
        <>
          <Button variant="outline" onClick={onClose}>{t('cancel')}</Button>
          <Button variant="outline" className={css.dangerAction} onClick={onConfirm}>{t('delete')}</Button>
        </>
      )}
    />
  )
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
