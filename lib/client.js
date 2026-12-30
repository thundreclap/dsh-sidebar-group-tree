/**
 * dsh-sidebar-groups — browser half.
 *
 * Registers a lower-priority occupant of the single `sidebar.workspaces` slot,
 * so it shadows the shipped browser view while the official ui-workspace plugin
 * keeps providing `ctx.uiWorkspace`, the workspaces Controller and the context
 * menus. The replacement renders three levels:
 *
 *   Workspace row → group row (your named folders + 未分组 + 已归档) → Session row
 *
 * Groups live in one Host-side document (exact Fetch route `/api/sidebar-groups`).
 * Opening, archiving, starting a session and permanent deletion all delegate to
 * the official Host services (deletion to the separate session-delete route), so
 * this bundle only owns presentation and the grouping document.
 *
 * Hand-written bundle: lazy factory id equals the package name, React comes from
 * the page module table, and styling uses only theme tokens.
 */
window.__ModuleLoader__.load({
  id: 'dsh-sidebar-groups',
  factory: (require) => {
    const React = require('react');
    const ReactDOM = require('react-dom');
    const h = React.createElement;

    /** Client locale namespace owned by this package. */
    const NS = 'dsh-sidebar-groups';

    /** Document-relative Host routes. */
    const GROUPS_ROUTE = 'api/sidebar-groups';
    const DELETE_ROUTE = 'api/session.delete';
    const RENAME_ROUTE = 'api/session.rename';
    const PIN_ROUTE = 'api/session.pin';

    /** Group ids and names. */
    const MAX_GROUP_NAME = 80;
    const UNGROUPED_KEY = '__ungrouped__';
    const ARCHIVED_KEY = '__archived__';
    const UNGROUPED_WORKSPACE = '__unassigned__';

    /** Relay slots owned by this occupant: they mirror the official sidebar's extension slots. */
    const RELAY_SLOT = {
      headerAction: 'sidebar-groups.relay.header.action',
      directoryFlow: 'sidebar-groups.relay.directoryFlow',
      rowLeading: 'sidebar-groups.relay.session.row.leading',
      rowTrailing: 'sidebar-groups.relay.session.row.trailing',
    };

    /** Child declarations for the relay slots; registered with our sidebar.workspaces entry. */
    const RELAY_DECLARATIONS = {
      [RELAY_SLOT.headerAction]: { kind: 'list', scope: 'root' },
      [RELAY_SLOT.directoryFlow]: { kind: 'single', scope: 'root' },
      [RELAY_SLOT.rowLeading]: { kind: 'list', scope: 'root', inline: true },
      [RELAY_SLOT.rowTrailing]: { kind: 'list', scope: 'root', inline: true },
    };

    /** Official extension slots whose declared winners we surface in our own tree. */
    const RELAY_SOURCES = [
      { source: 'sidebar.workspaces.header.action', relay: RELAY_SLOT.headerAction, kind: 'list' },
      { source: 'sidebar.workspaces.directoryFlow', relay: RELAY_SLOT.directoryFlow, kind: 'single' },
      { source: 'sidebar.session.row.leading', relay: RELAY_SLOT.rowLeading, kind: 'list' },
      { source: 'sidebar.session.row.trailing', relay: RELAY_SLOT.rowTrailing, kind: 'list' },
    ];

    /**
     * Official context-menu providers our menu already reproduces. Actions resolved from
     * other providers are appended unchanged through ctx.contextMenus.resolve().
     */
    const DUPLICATE_CONTEXT_MENU_PROVIDERS = {
      session: ['session.pin', 'session.rename', 'session.read-state', 'session.fork', 'session.id', 'session.archive'],
      workspace: ['workspace.edit', 'workspace.delete', 'workspace.archiveAllSessions'],
    };

    /** Panel styling; theme tokens only. */
    const CSS = [
      '.dsh-sbg-root { position: relative; box-sizing: border-box; display: flex; flex-direction: column;',
      '  height: 100cqh; max-height: 100cqh; min-height: 0; }',
      '.dsh-sbg-toolbar { display: flex; align-items: center; gap: 6px; padding: 0 8px 6px; flex: none; }',
      '.dsh-sbg-toolbarBtns { display: inline-flex; align-items: center; gap: 2px; flex: none; }',
      '.dsh-sbg-iconBtn {',
      '  display: inline-flex; align-items: center; justify-content: center;',
      '  width: 22px; height: 22px; padding: 0; border: 0; border-radius: var(--dsw-radius-sm);',
      '  background: transparent; color: var(--dsw-alias-label-secondary);',
      '  font: inherit; font-size: var(--dsh-content-font-size-secondary, 13px); cursor: pointer;',
      '}',
      '.dsh-sbg-iconBtn:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }',
      '.dsh-sbg-iconBtn:disabled { opacity: 0.5; cursor: default; }',
      '.dsh-sbg-filter { flex: 1; min-width: 0; box-sizing: border-box; font: inherit; font-size: var(--dsh-content-font-size-secondary, 13px);',
      '  padding: 3px 8px; border: 0.5px solid var(--dsw-alias-border-l2);',
      '  border-radius: var(--dsw-radius-sm); background: var(--dsw-alias-bg-layer-1);',
      '  color: var(--dsw-alias-label-primary); outline: none; }',
      '.dsh-sbg-filter:focus { border-color: var(--dsw-alias-brand-primary); }',
      '.dsh-sbg-toggle { display: inline-flex; align-items: center; gap: 4px; flex: none;',
      '  color: var(--dsw-alias-label-tertiary); font-size: var(--dsh-content-font-size-secondary, 13px); cursor: pointer; }',
      '.dsh-sbg-list { flex: 1; min-height: 0; overflow-y: auto; padding: 0 0 8px; }',
      '.dsh-sbg-row {',
      '  --dsh-sidebar-paint-inset: 3px; box-sizing: border-box; display: flex; align-items: center;',
      '  gap: 6px; min-height: 30px; padding: 2px var(--dsh-sidebar-row-padding, 12px);',
      '  margin: 0 4px; border: 0; border-radius: var(--dsw-radius-sm);',
      '  background: transparent; color: var(--dsw-alias-label-primary);',
      '  font: inherit; font-size: var(--dsh-content-font-size-secondary, 13px); line-height: calc(20px + var(--dsh-content-font-delta, 0px)); text-align: left; width: calc(100% - 8px);',
      '}',
      '.dsh-sbg-row:hover { background: var(--dsw-alias-interactive-bg-hover); }',
      '.dsh-sbg-row[data-level="group"] { padding-left: calc(var(--dsh-sidebar-row-padding, 12px) + 14px); }',
      '.dsh-sbg-row[data-level="session"] { padding-left: calc(var(--dsh-sidebar-row-padding, 12px) + 32px); }',
      '.dsh-sbg-chevron { flex: none; width: 12px; height: 12px; display: inline-flex; align-items: center;',
      '  justify-content: center; color: var(--dsw-alias-label-tertiary); font-size: 9px; cursor: pointer; }',
      '.dsh-sbg-glyph { flex: none; width: 16px; height: 16px; display: inline-flex; align-items: center;',
      '  justify-content: center; color: var(--dsw-alias-label-secondary); }',
      '.dsh-sbg-glyph svg { width: calc(16px + var(--dsh-content-font-delta, 0px)); height: calc(16px + var(--dsh-content-font-delta, 0px)); }',
      '.dsh-sbg-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.dsh-sbg-titleName { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.dsh-sbg-count { flex: none; font-size: calc(var(--dsh-content-font-size-secondary, 13px) - 2px); color: var(--dsw-alias-label-tertiary); }',
      '.dsh-sbg-meta { flex: none; font-size: calc(var(--dsh-content-font-size-secondary, 13px) - 2px); color: var(--dsw-alias-label-tertiary); }',
      '.dsh-sbg-dot { flex: none; width: 6px; height: 6px; border-radius: 50%;',
      '  background: var(--dsw-alias-state-idle-primary); }',
      '.dsh-sbg-dot[data-state="running"] { background: var(--dsw-alias-state-success-primary); }',
      '.dsh-sbg-dot[data-state="archived"] { background: var(--dsw-alias-label-tertiary); }',
      '.dsh-sbg-actions { display: none; align-items: center; gap: 2px; flex: none; }',
      '.dsh-sbg-row:hover .dsh-sbg-actions, .dsh-sbg-row:focus-within .dsh-sbg-actions { display: inline-flex; }',
      '.dsh-sbg-row:hover .dsh-sbg-meta, .dsh-sbg-row:focus-within .dsh-sbg-meta { display: none; }',
      '.dsh-sbg-action { display: inline-flex; align-items: center; justify-content: center;',
      '  min-width: 22px; height: 22px; padding: 0 4px; border: 0; border-radius: var(--dsw-radius-sm);',
      '  background: transparent; color: var(--dsw-alias-label-secondary); font: inherit;',
      '  font-size: calc(var(--dsh-content-font-size-secondary, 13px) - 2px); cursor: pointer; }',
      '.dsh-sbg-action:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }',
      '.dsh-sbg-inline { display: flex; align-items: center; gap: 6px; padding: 2px 12px 4px 26px; }',
      '.dsh-sbg-inlineInput { flex: 1; min-width: 0; box-sizing: border-box; font: inherit; font-size: var(--dsh-content-font-size-secondary, 13px);',
      '  padding: 2px 6px; border: 0.5px solid var(--dsw-alias-brand-primary);',
      '  border-radius: var(--dsw-radius-sm); background: var(--dsw-alias-bg-layer-1);',
      '  color: var(--dsw-alias-label-primary); outline: none; }',
      '.dsh-sbg-secondary { color: var(--dsw-alias-label-tertiary); }',
      '.dsh-sbg-empty { padding: 6px 12px; color: var(--dsw-alias-label-tertiary); font-size: var(--dsh-content-font-size-secondary, 13px); }',
      '.dsh-sbg-error { padding: 4px 12px 8px; color: var(--dsw-alias-state-error-primary); font-size: var(--dsh-content-font-size-secondary, 13px); }',
      '.dsh-sbg-menu { position: fixed; z-index: 1200; min-width: 160px; max-width: 240px; padding: 4px;',
      '  border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-2);',
      '  box-shadow: var(--dsw-elevation-prominent); }',
      '.dsh-sbg-menuItem { display: flex; align-items: center; gap: 7px; width: 100%; padding: 5px 8px; border: 0; border-radius: var(--dsw-radius-sm);',
      '  background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: var(--dsh-content-font-size-secondary, 13px);',
      '  text-align: left; cursor: pointer; }',
      '.dsh-sbg-menuIcon { flex: none; width: calc(14px + var(--dsh-content-font-delta, 0px)); height: calc(14px + var(--dsh-content-font-delta, 0px)); }',
      '.dsh-sbg-menuLabel { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.dsh-sbg-menuItem:hover { background: var(--dsw-alias-interactive-bg-hover); }',
      '.dsh-sbg-menuItem[data-danger="true"] { color: var(--dsw-alias-state-error-primary); }',
      '.dsh-sbg-menuSep { height: 0.5px; margin: 4px 8px; background: var(--dsw-alias-border-l2); }',
      '.dsh-sbg-menuItem:disabled { opacity: 0.45; cursor: default; }',
      '.dsh-sbg-menuItem:disabled:hover { background: transparent; }',
      '.dsh-sbg-menuItem[data-depth="1"] { padding-left: 26px; }',
      '.dsh-sbg-menuGroup { display: flex; align-items: center; gap: 7px; width: 100%; padding: 5px 8px 2px;',
      '  color: var(--dsw-alias-label-tertiary); font-size: calc(var(--dsh-content-font-size-secondary, 13px) - 1px); }',
      '.dsh-sbg-menuImg { flex: none; width: calc(14px + var(--dsh-content-font-delta, 0px)); height: calc(14px + var(--dsh-content-font-delta, 0px)); object-fit: contain; }',
      '.dsh-sbg-slotHeader { display: inline-flex; align-items: center; gap: 2px; flex: none; }',
      '.dsh-sbg-slotLeading, .dsh-sbg-slotTrailing { display: inline-flex; align-items: center; gap: 2px; flex: none;',
      '  color: var(--dsw-alias-label-secondary); }',
      '.dsh-sbg-pin { display: inline-flex; align-items: center; flex: none; color: var(--dsw-alias-label-tertiary); }',
      '.dsh-sbg-backdrop { position: fixed; inset: 0; z-index: 1199; background: transparent; }',
    ].join('\n');

    /** English fallback copy. */
    const FALLBACK = {
      workspaces: 'Workspaces',
      ungroupedWorkspace: 'Ungrouped',
      ungrouped: 'Ungrouped',
      archived: 'Archived',
      filter: 'Filter conversations',
      showArchived: 'Archived',
      refreshData: 'Refresh list and groups',
      reloadPage: 'Reload the page (no app restart needed)',
      newGroup: 'New group',
      addWorkspace: 'Add workspace',
      editWorkspace: 'Edit workspace…',
      deleteWorkspace: 'Delete workspace…',
      archiveAllSessions: 'Archive all conversations',
      more: 'More',
      newSession: 'New conversation',
      rename: 'Rename',
      renameSession: 'Rename conversation',
      renameSessionInvalid: 'Enter a title of 1-200 characters.',
      renameFailed: 'Rename failed: {message}',
      pinSession: 'Pin conversation',
      unpinSession: 'Unpin conversation',
      markRead: 'Mark as read',
      markUnread: 'Mark as unread',
      forkSession: 'Fork conversation',
      copySessionId: 'Copy conversation ID',
      remove: 'Delete group',
      removeConfirm: 'Delete group “{name}”? Its conversations move back to Ungrouped.',
      open: 'Open',
      archive: 'Archive',
      unarchive: 'Unarchive',
      fileInto: 'File into “{name}”',
      clearGroup: 'Remove from group',
      deleteSession: 'Delete permanently',
      archiveDelete: 'Archive and delete permanently',
      deleteConfirm: 'Permanently delete “{title}”? It must be archived first; running work is stopped.',
      deleteConfirmActive: 'Permanently delete “{title}”? It is not archived yet: running work is stopped, the conversation is archived, then its log and cached state are removed. This cannot be undone.',
      deleteFailed: 'Delete failed: {message}',
      errNotArchived: 'The conversation is not archived yet, so the Host refused the delete. Try again in a moment.',
      errMissing: 'That conversation no longer exists; refresh the list.',
      errRetained: 'The Host still holds that conversation (a window or a recent view). Close it or restart DeepSeek Harness, then delete again.',
      errBusy: 'That conversation is still running a turn; stop it first.',
      errSubagent: 'That conversation is a subagent whose creator still exists; delete its parent instead.',
      errDeleteUnsupported: 'This build cannot delete conversations (the storage backend lacks deletion support).',
      deleteWorkspaceConfirm: 'Delete the workspace “{name}”? Its conversations and files stay; only the workspace registration is removed.',
      archiveAllConfirm: 'Archive every conversation in the workspace “{name}”? Running work is stopped through the official archive path.',
      actionFailed: 'Action failed: {message}',
      nameTaken: 'A group with that name already exists.',
      nameInvalid: 'Enter a group name of at most 80 characters.',
      loading: 'Loading groups…',
      loadFailed: 'Groups could not be loaded: {message}',
      empty: 'No conversations match.',
      justNow: 'just now',
      minutesAgo: '{n} min ago',
      hoursAgo: '{n} h ago',
      daysAgo: '{n} d ago',
    };

    /** Browser dictionaries. */
    const DICTS = {
      en: FALLBACK,
      zh: {
        workspaces: '工作区',
        ungroupedWorkspace: '未分组',
        ungrouped: '未分组',
        archived: '已归档',
        filter: '筛选会话',
        showArchived: '显示归档',
        refreshData: '刷新数据（会话列表 + 分组）',
        reloadPage: '重新加载页面（不用重启应用）',
      newGroup: '新建分组',
      addWorkspace: '添加工作区',
      editWorkspace: '编辑工作区…',
      deleteWorkspace: '删除工作区…',
      archiveAllSessions: '归档全部会话',
        more: '更多',
      newSession: '新建会话',
      rename: '重命名',
      renameSession: '重命名会话',
      renameSessionInvalid: '标题不能为空，最多 200 个字符。',
      renameFailed: '重命名失败：{message}',
      pinSession: '置顶会话',
      unpinSession: '取消置顶',
      markRead: '标记为已读',
      markUnread: '标记为未读',
      forkSession: '创建分支',
      copySessionId: '复制会话 ID',
        remove: '删除分组',
        removeConfirm: '删除分组“{name}”？组内会话会回到“未分组”。',
        open: '打开',
        archive: '归档',
        unarchive: '取消归档',
        fileInto: '归入“{name}”',
        clearGroup: '移出分组',
        deleteSession: '永久删除',
        archiveDelete: '归档并永久删除',
        deleteConfirm: '永久删除“{title}”？会先归档（运行中的工作会被停止），然后删除日志与缓存，不可恢复。',
        deleteConfirmActive: '永久删除“{title}”？该会话尚未归档：会先停止正在运行的工作并归档，然后删除日志与缓存，不可恢复。',
        deleteFailed: '删除失败：{message}',
        errNotArchived: '会话还没归档完成，宿主拒绝了删除；请稍后再试一次。',
        errMissing: '该会话已不存在，请刷新列表。',
        errRetained: '宿主仍占用该会话（窗口打开过或最近查看）。关掉它或重启 DeepSeek Harness 后再删。',
      errBusy: '该会话还有回合在运行，先停止再删除。',
      errSubagent: '这是子智能体会话且其创建者仍在；请删除父会话。',
      errDeleteUnsupported: '当前构建的存储后端不支持删除会话。',
      deleteWorkspaceConfirm: '删除工作区“{name}”？会话和文件不会删除，只移除工作区注册。',
      archiveAllConfirm: '归档工作区“{name}”里的全部会话？运行中的工作会经官方归档路径停止。',
        actionFailed: '操作失败：{message}',
        nameTaken: '已经有同名分组了。',
        nameInvalid: '名称不能为空，且不超过 80 个字符。',
        loading: '正在加载分组…',
        loadFailed: '分组加载失败：{message}',
        empty: '没有匹配的会话。',
        justNow: '刚刚',
        minutesAgo: '{n} 分钟前',
        hoursAgo: '{n} 小时前',
        daysAgo: '{n} 天前',
      },
    };

    /**
     * Interpolate a dictionary entry.
     * @param template - dictionary text.
     * @param values - placeholder values.
     * @returns resolved text.
     */
    function format(template, values) {
      return String(template).replace(/\{(\w+)\}/g, (match, key) => (
        values && Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : match
      ));
    }

    /** The empty grouping document. */
    function emptyDocument() {
      return { version: 1, revision: 0, groups: [], assignments: {}, preferences: {} };
    }

    /**
     * Tolerantly normalize a Host document.
     * @param input - untrusted value.
     * @returns a document safe to render.
     */
    function normalizeDocument(input) {
      const source = input !== null && typeof input === 'object' && !Array.isArray(input) ? input : {};
      const groups = [];
      const ids = new Set();
      for (const raw of Array.isArray(source.groups) ? source.groups : []) {
        if (raw === null || typeof raw !== 'object') continue;
        if (typeof raw.id !== 'string' || raw.id === '' || ids.has(raw.id)) continue;
        if (typeof raw.workspaceId !== 'string' || raw.workspaceId === '') continue;
        if (typeof raw.name !== 'string' || raw.name.trim() === '') continue;
        ids.add(raw.id);
        groups.push({
          id: raw.id,
          workspaceId: raw.workspaceId,
          name: raw.name.trim().slice(0, MAX_GROUP_NAME),
          order: Number.isFinite(raw.order) ? raw.order : groups.length,
        });
      }
      const assignments = {};
      const rawAssignments = source.assignments !== null && typeof source.assignments === 'object' && !Array.isArray(source.assignments)
        ? source.assignments
        : {};
      for (const [sessionId, groupId] of Object.entries(rawAssignments)) {
        if (typeof groupId !== 'string' || !ids.has(groupId)) continue;
        assignments[sessionId] = groupId;
      }
      const preferences = {};
      const rawPreferences = source.preferences !== null && typeof source.preferences === 'object' && !Array.isArray(source.preferences)
        ? source.preferences
        : {};
      if (typeof rawPreferences.showArchived === 'boolean') preferences.showArchived = rawPreferences.showArchived;
      return { version: 1, revision: 0, groups, assignments, preferences };
    }

    /**
     * Create one group id.
     * @returns a safe random token.
     */
    function makeGroupId() {
      return `g-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    }

    /**
     * Add one group inside a Workspace.
     * @param doc - current document.
     * @param workspaceId - owning Workspace.
     * @param name - group name.
     * @returns the next document, or `undefined` when invalid.
     */
    function withAddedGroup(doc, workspaceId, name) {
      const trimmed = typeof name === 'string' ? name.trim() : '';
      if (trimmed === '' || trimmed.length > MAX_GROUP_NAME) return undefined;
      if (doc.groups.some((group) => group.workspaceId === workspaceId && group.name === trimmed)) return undefined;
      const order = doc.groups.reduce((value, group) => Math.max(value, group.order), 0) + 1;
      return { ...doc, groups: [...doc.groups, { id: makeGroupId(), workspaceId, name: trimmed, order }] };
    }

    /**
     * Rename one group.
     * @param doc - document.
     * @param groupId - target group.
     * @param name - new name.
     * @returns next document, or `undefined` when invalid.
     */
    function withRenamedGroup(doc, groupId, name) {
      const trimmed = typeof name === 'string' ? name.trim() : '';
      if (trimmed === '' || trimmed.length > MAX_GROUP_NAME) return undefined;
      const target = doc.groups.find((group) => group.id === groupId);
      if (target === undefined) return undefined;
      if (doc.groups.some((group) => group.id !== groupId && group.workspaceId === target.workspaceId && group.name === trimmed)) return undefined;
      return { ...doc, groups: doc.groups.map((group) => (group.id === groupId ? { ...group, name: trimmed } : group)) };
    }

    /**
     * Remove one group and its assignments.
     * @param doc - document.
     * @param groupId - target group.
     * @returns next document.
     */
    function withoutGroup(doc, groupId) {
      const assignments = {};
      for (const [sessionId, value] of Object.entries(doc.assignments)) {
        if (value !== groupId) assignments[sessionId] = value;
      }
      return { ...doc, groups: doc.groups.filter((group) => group.id !== groupId), assignments };
    }

    /**
     * Assign one Session to a group, or clear its assignment.
     * @param doc - document.
     * @param sessionId - target Session.
     * @param groupId - group id, or `''`.
     * @returns next document.
     */
    function withAssignment(doc, sessionId, groupId) {
      const assignments = { ...doc.assignments };
      const group = doc.groups.find((entry) => entry.id === groupId);
      if (groupId === '' || group === undefined) delete assignments[sessionId];
      else assignments[sessionId] = groupId;
      return { ...doc, assignments };
    }

    /**
     * Record one view preference in a copy of the document.
     * @param doc - current document.
     * @param key - preference key (`showArchived`).
     * @param value - preference value.
     * @returns the next document.
     */
    function withPreference(doc, key, value) {
      if (key !== 'showArchived') return doc;
      const preferences = { ...(doc.preferences !== null && typeof doc.preferences === 'object' ? doc.preferences : {}) };
      preferences.showArchived = value === true;
      return { ...doc, preferences };
    }

    /**
     * Format a relative timestamp.
     * @param value - epoch milliseconds.
     * @param now - current epoch milliseconds.
     * @param t - locale translator.
     * @returns short relative text.
     */
    function relativeTime(value, now, t) {
      if (!Number.isFinite(value) || value <= 0) return '';
      const translate = typeof t === 'function' ? t : (key, values) => format(FALLBACK[key] ?? key, values);
      const seconds = Math.max(0, Math.round((now - value) / 1000));
      if (seconds < 45) return translate('justNow');
      const minutes = Math.round(seconds / 60);
      if (minutes < 60) return translate('minutesAgo', { n: minutes });
      const hours = Math.round(minutes / 60);
      if (hours < 24) return translate('hoursAgo', { n: hours });
      const days = Math.round(hours / 24);
      return translate('daysAgo', { n: days });
    }

    /**
     * Place one context menu near the pointer without crossing the window edge.
     * The menu is rendered into `document.body`, so these are viewport pixels.
     * @param clientX - pointer X in viewport pixels.
     * @param clientY - pointer Y in viewport pixels.
     * @param itemCount - number of rows, used to estimate the menu height.
     * @param viewportWidth - window inner width.
     * @param viewportHeight - window inner height.
     * @returns the fixed-position offset for the menu.
     */
    function menuPosition(clientX, clientY, itemCount, viewportWidth, viewportHeight) {
      const width = 200;
      const height = (Number.isFinite(itemCount) ? itemCount : 0) * 30 + 12;
      return {
        x: Math.max(8, Math.min(clientX + 4, viewportWidth - width - 8)),
        y: Math.max(8, Math.min(clientY + 4, viewportHeight - height - 8)),
      };
    }

    /**
     * Drop the context-menu actions our own menu already reproduces. Everything
     * else (other plugins' contributions) is appended unchanged from the official
     * registry, so their labels, submenus and execution callbacks stay authoritative.
     * @param kind - context-menu target kind (`session` or `workspace`).
     * @param views - resolved action views from ctx.contextMenus.resolve().
     * @returns the views that should be appended to our menu.
     */
    function extraMenuViews(kind, views) {
      const items = Array.isArray(views) ? views : [];
      const providers = DUPLICATE_CONTEXT_MENU_PROVIDERS[kind];
      if (!Array.isArray(providers) || providers.length === 0) return items.filter((view) => view !== null && typeof view === 'object' && typeof view.id === 'string');
      const prefixes = providers.map((id) => `${encodeURIComponent(id)}/`);
      return items.filter((view) => view !== null && typeof view === 'object' && typeof view.id === 'string'
        && !prefixes.some((prefix) => view.id.startsWith(prefix)));
    }

    /**
     * Count the rendered rows of appended views, for the menu height estimate.
     * @param views - appended action views.
     * @returns number of rows including one level of children.
     */
    function countMenuExtraRows(views) {
      if (!Array.isArray(views)) return 0;
      let rows = 0;
      for (const view of views) {
        if (view === null || typeof view !== 'object') continue;
        rows += 1;
        if (Array.isArray(view.children)) rows += view.children.length;
      }
      return rows;
    }

    /**
     * Build the relay registration for one official slot winner. Entries that declare
     * child slots or store seats stay out: their declarations and lifecycle belong to
     * their own entry and cannot be reproduced safely under ours.
     * @param kind - source slot kind (`list` or `single`).
     * @param relayKey - our declared relay slot.
     * @param entry - a StoredEntry from the official slot.
     * @returns register options, or `null` when the entry cannot be mirrored.
     */
    function relayRegistration(kind, relayKey, entry) {
      if (entry === null || typeof entry !== 'object' || entry.component === undefined || entry.component === null) return null;
      if (entry.children !== undefined || entry.store !== undefined) return null;
      const registration = { name: relayKey };
      if (typeof entry.locale === 'string') registration.locale = entry.locale;
      if (typeof entry.inject === 'function') registration.inject = entry.inject;
      const options = entry.options !== null && typeof entry.options === 'object' ? entry.options : {};
      if (kind === 'list') {
        if (typeof options.id !== 'string' || options.id === '') return null;
        registration.id = options.id;
        if (typeof options.order === 'number') registration.order = options.order;
        if (options.label !== undefined) registration.label = options.label;
      }
      return registration;
    }

    /**
     * Keep one relay slot in step with the winners of an official slot: mirror each
     * winner by re-registering its own component, inject face and locale, and withdraw
     * mirrors as soon as the official winner changes or the source plugin unloads.
     * @param ctx - our browser plugin context.
     * @param spec - source slot, relay slot and kind.
     * @returns disposer removing the mirrors and the change listener.
     */
    function installSlotRelay(ctx, spec) {
      const mirrors = new Map();
      const remove = (entry) => {
        const dispose = mirrors.get(entry);
        if (dispose === undefined) return;
        mirrors.delete(entry);
        try { dispose(); } catch { /* the contribution is already withdrawn */ }
      };
      const sync = () => {
        let winners = [];
        try { winners = ctx.slots.entriesOfSlot(spec.source); } catch { winners = []; }
        const desired = new Set(Array.isArray(winners) ? winners : []);
        for (const entry of [...mirrors.keys()]) if (!desired.has(entry)) remove(entry);
        for (const entry of desired) {
          if (mirrors.has(entry)) continue;
          const registration = relayRegistration(spec.kind, spec.relay, entry);
          if (registration === null) continue;
          try {
            const dispose = ctx.slots.register(registration, entry.component);
            if (typeof dispose === 'function') mirrors.set(entry, dispose);
          } catch { /* an entry that cannot be re-registered stays out of the relay */ }
        }
      };
      sync();
      let off = () => {};
      try {
        if (typeof ctx.on === 'function') {
          const handle = ctx.on('slots/changed', (key) => { if (key === spec.source) sync(); });
          if (typeof handle === 'function') off = handle;
          else if (handle !== null && typeof handle === 'object' && typeof handle.dispose === 'function') off = () => handle.dispose();
        }
      } catch { off = () => {}; }
      return () => {
        try { off(); } catch { /* already withdrawn */ }
        for (const entry of [...mirrors.keys()]) remove(entry);
      };
    }

    /**
     * Install the relays for every official sidebar slot we surface. Kept inside
     * our sidebar.workspaces injection so it follows our occupant's lifetime and
     * re-installs after an HMR re-declaration of that slot.
     * @param ctx - our browser plugin context.
     * @returns disposer removing every relay and listener.
     */
    function installSlotRelays(ctx) {
      if (ctx === null || typeof ctx !== 'object' || ctx.slots === null || typeof ctx.slots !== 'object') return () => {};
      if (typeof ctx.slots.register !== 'function' || typeof ctx.slots.entriesOfSlot !== 'function') return () => {};
      const stops = RELAY_SOURCES.map((spec) => installSlotRelay(ctx, spec));
      return () => { for (const stop of stops.reverse()) { try { stop(); } catch { /* already withdrawn */ } } };
    }

    /**
     * Build the three-level render tree.
     * @param doc - grouping document.
     * @param workspaces - `useWorkspaces` snapshot.
     * @param sessionState - `useSessions` snapshot.
     * @param options - showArchived, filter, now.
     * @returns workspace rows with group buckets and entries.
     */
    function buildTree(doc, workspaces, sessionState, options) {
      const showArchived = options !== null && typeof options === 'object' && options.showArchived === true;
      const filterText = options !== null && typeof options === 'object' && typeof options.filter === 'string'
        ? options.filter.trim().toLowerCase()
        : '';
      const now = options !== null && typeof options === 'object' && typeof options.now === 'number' ? options.now : Date.now();
      const formatTime = options !== null && typeof options === 'object' && typeof options.formatTime === 'function'
        ? options.formatTime
        : (value) => relativeTime(value, now, undefined);
      const workspaceItems = workspaces !== null && typeof workspaces === 'object' && Array.isArray(workspaces.items) ? workspaces.items : [];
      const pinned = new Set(workspaces !== null && typeof workspaces === 'object' && Array.isArray(workspaces.pinnedSessionIds) ? workspaces.pinnedSessionIds : []);
      const archivedIds = new Set(workspaces !== null && typeof workspaces === 'object' && Array.isArray(workspaces.archivedSessionIds) ? workspaces.archivedSessionIds : []);
      const byId = sessionState !== null && typeof sessionState === 'object' && sessionState.byId !== null && typeof sessionState.byId === 'object'
        ? sessionState.byId
        : {};
      const ids = sessionState !== null && typeof sessionState === 'object' && Array.isArray(sessionState.ids) ? sessionState.ids : [];

      const membership = new Map();
      for (const workspace of workspaceItems) {
        if (workspace === null || typeof workspace !== 'object' || !Array.isArray(workspace.sessionIds)) continue;
        for (const sessionId of workspace.sessionIds) {
          if (!membership.has(String(sessionId))) membership.set(String(sessionId), String(workspace.workspaceId));
        }
      }

      const groupByWorkspace = new Map();
      for (const group of Array.isArray(doc.groups) ? doc.groups : []) {
        const list = groupByWorkspace.get(group.workspaceId) ?? [];
        list.push(group);
        groupByWorkspace.set(group.workspaceId, list);
      }
      for (const list of groupByWorkspace.values()) list.sort((left, right) => left.order - right.order || left.name.localeCompare(right.name));

      const buckets = new Map();
      const ensureBucket = (workspaceId) => {
        let bucket = buckets.get(workspaceId);
        if (bucket === undefined) {
          bucket = { groups: new Map(), ungrouped: [], archived: [] };
          buckets.set(workspaceId, bucket);
        }
        return bucket;
      };
      const passesFilter = (title) => filterText === '' || title.toLowerCase().includes(filterText);

      for (const id of ids) {
        const row = byId[id];
        if (row === undefined || row === null) continue;
        if (row.origin === 'subagent' || row.origin === 'side') continue;
        if (row.blank === true) continue;
        const title = typeof row.displayTitle === 'string' && row.displayTitle.trim() !== ''
          ? row.displayTitle
          : (typeof row.title === 'string' && row.title.trim() !== '' ? row.title : String(id));
        if (!passesFilter(title)) continue;
        const sessionId = String(id);
        const workspaceId = membership.get(sessionId) ?? UNGROUPED_WORKSPACE;
        const archived = archivedIds.has(sessionId);
        if (archived && !showArchived) continue;
        const entry = {
          sessionId,
          workspaceId,
          title,
          updatedAt: typeof row.updatedAt === 'number' ? row.updatedAt : 0,
          running: row.running === true,
          archived,
          pinned: pinned.has(sessionId),
          time: formatTime(typeof row.updatedAt === 'number' ? row.updatedAt : 0),
        };
        const bucket = ensureBucket(workspaceId);
        if (archived) {
          bucket.archived.push(entry);
          continue;
        }
        const groupId = doc.assignments !== null && typeof doc.assignments === 'object' ? doc.assignments[sessionId] : undefined;
        const group = typeof groupId === 'string' ? (groupByWorkspace.get(workspaceId) ?? []).find((candidate) => candidate.id === groupId) : undefined;
        if (group !== undefined) {
          const entries = bucket.groups.get(group.id) ?? [];
          entries.push(entry);
          bucket.groups.set(group.id, entries);
        } else {
          bucket.ungrouped.push(entry);
        }
      }

      const byRecency = (left, right) => {
        if (left.pinned !== right.pinned) return left.pinned ? -1 : 1;
        return right.updatedAt - left.updatedAt;
      };
      let rowCount = 0;
      const rows = [];
      const pushWorkspace = (workspaceId, title, path) => {
        const bucket = buckets.get(workspaceId);
        const definitions = groupByWorkspace.get(workspaceId) ?? [];
        const groupRows = definitions.map((group) => ({
          id: group.id,
          name: group.name,
          sessions: (bucket?.groups.get(group.id) ?? []).sort(byRecency),
        }));
        groupRows.push({ id: UNGROUPED_KEY, name: null, sessions: (bucket?.ungrouped ?? []).sort(byRecency) });
        if (showArchived) groupRows.push({ id: ARCHIVED_KEY, name: null, sessions: (bucket?.archived ?? []).sort(byRecency) });
        const total = groupRows.reduce((sum, group) => sum + group.sessions.length, 0);
        rowCount += total;
        rows.push({ id: workspaceId, title, path, groups: groupRows, total });
      };
      for (const workspace of workspaceItems) {
        if (workspace === null || typeof workspace !== 'object') continue;
        const workspaceId = String(workspace.workspaceId);
        const path = typeof workspace.path === 'string' ? workspace.path : '';
        const title = typeof workspace.title === 'string' && workspace.title.trim() !== '' ? workspace.title : path;
        pushWorkspace(workspaceId, title, path);
      }
      if (buckets.has(UNGROUPED_WORKSPACE)) pushWorkspace(UNGROUPED_WORKSPACE, null, '');
      return { rows, total: rowCount };
    }

    /** Load the grouping document from the Host. */
    async function loadDocument() {
      const response = await fetch(GROUPS_ROUTE, { method: 'GET', credentials: 'same-origin' });
      let payload = null;
      try {
        payload = await response.json();
      } catch { /* fall through */ }
      if (!response.ok || payload === null || payload.ok !== true) {
        const message = payload && payload.error && typeof payload.error.message === 'string' ? payload.error.message : `HTTP ${response.status}`;
        throw new Error(message);
      }
      return {
        doc: normalizeDocument(payload.doc),
        warnings: Array.isArray(payload.warnings) ? payload.warnings.filter((entry) => typeof entry === 'string') : [],
      };
    }

    /**
     * Replace the grouping document on the Host.
     * @param doc - next document.
     * @returns the Host-confirmed document.
     */
    async function saveDocument(doc) {
      const response = await fetch(GROUPS_ROUTE, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          groups: doc.groups,
          assignments: doc.assignments,
          preferences: doc.preferences !== null && typeof doc.preferences === 'object' ? doc.preferences : {},
          revision: doc.revision,
        }),
      });
      let payload = null;
      try {
        payload = await response.json();
      } catch { /* fall through */ }
      if (!response.ok || payload === null || payload.ok !== true) {
        const message = payload && payload.error && typeof payload.error.message === 'string' ? payload.error.message : `HTTP ${response.status}`;
        throw new Error(message);
      }
      return normalizeDocument(payload.doc);
    }

    /** Folder glyph. */
    const FOLDER = h('svg', { viewBox: '0 0 16 16', width: 16, height: 16, 'aria-hidden': true, focusable: 'false' },
      h('path', {
        d: 'M1.8 4.4h4l1.2 1.5h7.2v6.4a1.2 1.2 0 0 1-1.2 1.2H3a1.2 1.2 0 0 1-1.2-1.2z',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.3,
        strokeLinejoin: 'round',
      }));

    /** Line icons shared by the row menus (14 px, currentColor). */
    const ICON_PATHS = {
      open: ['M4.5 11.5L11.5 4.5', 'M6.5 4.5h5v5'],
      pin: ['M5.4 2.3h5.2', 'M6.1 3.4h3.8l1 3.3H5.1z', 'M4.4 6.7h7.2', 'M8 6.7v6.7'],
      unpin: ['M5.4 2.3h5.2', 'M6.1 3.4h3.8l1 3.3H5.1z', 'M4.4 6.7h7.2', 'M8 6.7v6.7', 'M3 3l10 10'],
      rename: ['M4 12l.9-2.7L11 3.2l1.8 1.8-6.1 6.1z'],
      read: ['M3.5 8.4l3 3 6-6.4'],
      unread: ['M8 4.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6z'],
      fork: [
        'M5 3.6v8.8',
        'M5 2.1a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3',
        'M9.6 3.8a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3',
        'M5 10.9a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3',
        'M5 8.1c0 2.3 4.6 1.2 4.6-1.4V5.3',
      ],
      copy: ['M6 3.4h4', 'M5.5 4.8h5v8h-5z', 'M7 7h2.2', 'M7 9.4h2.2'],
      archive: ['M3 4.5h10', 'M4 4.5v7.3h8V4.5', 'M6 7.5h4'],
      unarchive: ['M3 4.5h10', 'M4 4.5v7.3h8V4.5', 'M8 11.2V7.4', 'M6.4 9l1.6-1.6 1.6 1.6'],
      group: ['M2.5 5h4l1 1.2h6v6.3h-11z'],
      ungroup: ['M2.5 5h4l1 1.2h6v6.3h-11z', 'M6 9.6h4'],
      delete: ['M3.5 4.5h9', 'M6 4.5V3h4v1.5', 'M4.5 4.5l.8 8h5.4l.8-8'],
    };

    /**
     * Render one menu icon.
     * @param name - icon key in {@link ICON_PATHS}.
     * @returns the SVG element, or `null` when the key is unknown.
     */
    function renderMenuIcon(name) {
      const paths = name === undefined ? undefined : ICON_PATHS[name];
      if (paths === undefined) return null;
      return h('svg', {
        className: 'dsh-sbg-menuIcon',
        viewBox: '0 0 16 16',
        width: 14,
        height: 14,
        'aria-hidden': true,
        focusable: 'false',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.4,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      }, paths.map((d, index) => h('path', { key: index, d })));
    }

    /**
     * The three-level sidebar browser.
     * @param props - owner props (`wide`), standard hooks, translator, and injected operations.
     */
    function SidebarBrowser(props) {
      const t = typeof props.t === 'function' ? props.t : (key, values) => format(FALLBACK[key] ?? key, values);
      const useSessionsHook = typeof props.useSessions === 'function' ? props.useSessions : () => undefined;
      const useWorkspacesHook = typeof props.useWorkspaces === 'function' ? props.useWorkspaces : () => undefined;
      const sectionScrollerProp = props.useSectionScroller;
      const useSectionScrollerHook = typeof sectionScrollerProp === 'function' ? sectionScrollerProp : undefined;
      const wide = props.wide !== false;
      const [doc, setDoc] = React.useState(null);
      const [error, setError] = React.useState('');
      const [loading, setLoading] = React.useState(true);
      const [refreshing, setRefreshing] = React.useState(false);
      const [filter, setFilter] = React.useState('');
      const [showArchived, setShowArchived] = React.useState(false);
      const [collapsedWorkspaces, setCollapsedWorkspaces] = React.useState({});
      const [collapsedGroups, setCollapsedGroups] = React.useState({});
      const [creatingFor, setCreatingFor] = React.useState('');
      const [createDraft, setCreateDraft] = React.useState('');
      const [renamingGroup, setRenamingGroup] = React.useState('');
      const [renameDraft, setRenameDraft] = React.useState('');
      const [renamingSession, setRenamingSession] = React.useState('');
      const [sessionRenameDraft, setSessionRenameDraft] = React.useState('');
      const [menu, setMenu] = React.useState(null);
      const [directoryFlow, setDirectoryFlow] = React.useState({ open: false, busy: false });
      const directoryFlowRef = React.useRef({ open: false, busy: false });
      const menuResolutionRef = React.useRef(null);
      /** Render seat for our relay slots; absent only when the slot kit cannot provide it. */
      const renderSlot = typeof props.renderSlot === 'function' ? props.renderSlot : null;

      React.useEffect(() => {
        let alive = true;
        setLoading(true);
        loadDocument()
          .then((loaded) => {
            if (!alive) return;
            setDoc(loaded.doc);
            setShowArchived(loaded.doc.preferences.showArchived === true);
            setError(loaded.warnings.length > 0 ? loaded.warnings.join(' · ') : '');
          })
          .catch((cause) => {
            if (alive) setError(t('loadFailed', { message: cause instanceof Error ? cause.message : String(cause) }));
          })
          .finally(() => {
            if (alive) setLoading(false);
          });
        return () => { alive = false; };
      }, []);

      React.useEffect(() => {
        if (menu === null) return undefined;
        const onKey = (event) => { if (event.key === 'Escape') setMenu(null); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
      }, [menu]);

      const menuOpen = menu !== null;
      React.useEffect(() => {
        if (!menuOpen) return undefined;
        return () => { disposeMenuResolution(); };
      }, [menuOpen]);

      const sessionState = useSessionsHook((state) => state);
      const workspaces = useWorkspacesHook((state) => state);
      const sectionScroller = useSectionScrollerHook === undefined
        ? (sectionScrollerProp !== null && typeof sectionScrollerProp === 'object' ? sectionScrollerProp : undefined)
        : useSectionScrollerHook();
      const current = doc ?? emptyDocument();
      // The tree is O(sessions + groups); memoize it so unrelated renders (menu
      // open/close, inline rename drafts, refresh spinner) never rebuild it.
      const tree = React.useMemo(() => buildTree(current, workspaces, sessionState, {
        showArchived,
        filter,
        formatTime: (value) => relativeTime(value, Date.now(), t),
      }), [current, workspaces, sessionState, showArchived, filter, t]);

      const persist = (next) => {
        if (next === undefined) {
          setError(t('nameTaken'));
          return;
        }
        setDoc(next);
        setError('');
        saveDocument(next)
          .then((confirmed) => setDoc(confirmed))
          .catch((cause) => {
            setError(t('actionFailed', { message: cause instanceof Error ? cause.message : String(cause) }));
            loadDocument().then((loaded) => setDoc(loaded.doc)).catch(() => {});
          });
      };

      /** Reload the Session list from the Host and the grouping document from disk. */
      const refreshData = () => {
        if (refreshing) return;
        setRefreshing(true);
        setError('');
        const sessionsRefresh = typeof props.refreshSessions === 'function' ? props.refreshSessions() : Promise.resolve();
        Promise.resolve(sessionsRefresh)
          .catch(() => {})
          .then(() => props.reloadGroups())
          .then((loaded) => {
            setDoc(loaded.doc);
            setError(loaded.warnings.length > 0 ? loaded.warnings.join(' · ') : '');
          })
          .catch((cause) => {
            setError(t('loadFailed', { message: cause instanceof Error ? cause.message : String(cause) }));
          })
          .finally(() => setRefreshing(false));
      };

      const runAction = (operation) => {
        try {
          const outcome = operation();
          if (outcome !== undefined && typeof outcome.then === 'function') {
            outcome.catch((cause) => {
              window.alert(t('actionFailed', { message: cause instanceof Error ? cause.message : String(cause) }));
            });
          }
        } catch (cause) {
          window.alert(t('actionFailed', { message: cause instanceof Error ? cause.message : String(cause) }));
        }
      };

      /** Drop the current context-menu resolution (if any) and its source subscription. */
      function disposeMenuResolution() {
        const current = menuResolutionRef.current;
        menuResolutionRef.current = null;
        if (current === null) return;
        try { current.off?.(); } catch { /* the source already withdrew */ }
        try { current.resolution.dispose(); } catch { /* the occurrence is already disposed */ }
      }

      /** Run one appended official action by its published id, then close our menu. */
      const selectExtraMenu = (id) => {
        const current = menuResolutionRef.current;
        if (current !== null) {
          try { current.resolution.select(id); } catch { /* the action is no longer available */ }
        }
        setMenu(null);
      };

      /** Mirror one directory-flow owner state into the async guard's ref. */
      const updateDirectoryFlow = (next) => {
        directoryFlowRef.current = next;
        setDirectoryFlow(next);
      };

      /**
       * Adopt a host directory as an official Workspace. This is the official
       * add-workspace behavior: create (or find) the Workspace, then open a new
       * Session in it. Header actions call it while no flow is open; the relayed
       * directory-flow occupant calls it with `fromFlow` while its flow is open.
       * @param path - absolute host directory path.
       * @param fromFlow - whether the relayed directory flow delivered the path.
       * @returns true once the Workspace was adopted; false when refused or failed.
       */
      const adoptWorkspace = (path, fromFlow) => {
        if (typeof path !== 'string' || path === '') return Promise.resolve(false);
        const state = directoryFlowRef.current;
        if (state.busy || (!fromFlow && state.open)) return Promise.resolve(false);
        if (typeof props.createWorkspace !== 'function') return Promise.resolve(false);
        updateDirectoryFlow({ open: fromFlow ? true : state.open, busy: true });
        return Promise.resolve()
          .then(() => props.createWorkspace(path))
          .then((workspace) => {
            updateDirectoryFlow({ open: false, busy: false });
            const workspaceId = workspace !== null && typeof workspace === 'object' ? workspace.workspaceId : undefined;
            if (workspaceId !== undefined) {
              try { props.startSession(workspaceId, { clearPreviousDraft: false }); } catch { /* navigation is best-effort */ }
            }
            return true;
          })
          .catch((cause) => {
            updateDirectoryFlow({ open: false, busy: false });
            setError(t('actionFailed', { message: cause instanceof Error ? cause.message : String(cause) }));
            return false;
          });
      };

      /** The toolbar's add-workspace button: official directory flow when available, native picker otherwise. */
      const requestAddWorkspace = () => {
        const state = directoryFlowRef.current;
        if (state.open || state.busy) return;
        const available = typeof props.hasDirectoryFlow === 'function' && props.hasDirectoryFlow();
        if (available) {
          updateDirectoryFlow({ ...state, open: true });
          return;
        }
        runAction(() => props.addWorkspace());
      };

      const headerActionOwner = {
        busy: directoryFlow.open || directoryFlow.busy,
        addWorkspace: (path) => adoptWorkspace(path, false),
      };
      const directoryFlowOwner = {
        open: directoryFlow.open,
        busy: directoryFlow.busy,
        onPicked: (path) => { void adoptWorkspace(path, true); },
        onCancel: () => updateDirectoryFlow({ ...directoryFlowRef.current, open: false }),
        onError: (message) => {
          updateDirectoryFlow({ ...directoryFlowRef.current, open: false, busy: false });
          setError(typeof message === 'string' ? message : String(message));
        },
      };

      const openMenu = (event, items, target) => {
        event.stopPropagation();
        disposeMenuResolution();
        setMenu({ anchorX: event.clientX, anchorY: event.clientY, items, extras: [], targetKind: target && typeof target === 'object' ? target.kind : null });
        if (target === undefined || target === null || typeof props.resolveContextMenu !== 'function') return;
        const resolution = props.resolveContextMenu(target);
        if (resolution === null || resolution === undefined || resolution.source === undefined) return;
        const record = { resolution, off: null };
        menuResolutionRef.current = record;
        try {
          const read = () => {
            if (menuResolutionRef.current !== record) return;
            let views = [];
            try { views = resolution.source.getSnapshot(); } catch { return; }
            const extras = extraMenuViews(target.kind, views);
            setMenu((previous) => previous === null ? previous : { ...previous, extras });
          };
          const unsubscribe = resolution.source.subscribe(read);
          record.off = typeof unsubscribe === 'function' ? unsubscribe : null;
          read();
        } catch { /* keep our own items when the official resolution fails */ }
      };

      const assign = (sessionId, groupId) => {
        persist(withAssignment(current, sessionId, groupId));
        setMenu(null);
      };

      const sessionMenu = (entry) => (event) => {
        const items = [{ label: t('open'), icon: 'open', run: () => props.openSession(entry.sessionId) }];
        const pinned = Array.isArray(workspaces?.pinnedSessionIds) && workspaces.pinnedSessionIds.includes(entry.sessionId);
        if (!entry.archived) {
          items.push({
            label: pinned ? t('unpinSession') : t('pinSession'),
            icon: pinned ? 'unpin' : 'pin',
            run: () => runAction(() => props.pinSession(entry.sessionId, !pinned, t)),
          });
        }
        items.push({
          label: t('renameSession'),
          icon: 'rename',
          run: () => { setRenamingSession(entry.sessionId); setSessionRenameDraft(entry.title); },
        });
        if (!entry.archived) {
          const readState = typeof props.sessionReadState === 'function' ? props.sessionReadState(entry.sessionId) : null;
          if (readState !== null && readState.ready) {
            items.push({
              label: readState.unread ? t('markRead') : t('markUnread'),
              icon: readState.unread ? 'read' : 'unread',
              run: () => runAction(() => props.markSession(entry.sessionId, !readState.unread)),
            });
          }
          items.push({
            label: t('forkSession'),
            icon: 'fork',
            run: () => runAction(() => props.forkSession(entry.sessionId)),
          });
        }
        items.push({ separator: true });
        items.push({
          label: t('copySessionId'),
          icon: 'copy',
          run: () => runAction(() => props.copySessionId(entry.sessionId)),
        });
        items.push({ separator: true });
        items.push({
          label: entry.archived ? t('unarchive') : t('archive'),
          icon: entry.archived ? 'unarchive' : 'archive',
          run: () => runAction(() => (entry.archived ? props.unarchiveSession(entry.sessionId) : props.archiveSession(entry.sessionId))),
        });
        const groups = current.groups.filter((group) => group.workspaceId === entry.workspaceId);
        if (groups.length > 0) {
          items.push({ separator: true });
          for (const group of groups) {
            items.push({ label: t('fileInto', { name: group.name }), icon: 'group', run: () => assign(entry.sessionId, group.id) });
          }
          if (typeof current.assignments[entry.sessionId] === 'string') {
            items.push({ label: t('clearGroup'), icon: 'ungroup', run: () => assign(entry.sessionId, '') });
          }
        }
        items.push({ separator: true });
        items.push({
          label: entry.archived ? t('deleteSession') : t('archiveDelete'),
          icon: 'delete',
          danger: true,
          run: () => runAction(() => props.deleteSession(entry.sessionId, entry.title, t, entry.archived)),
        });
        openMenu(event, items, { kind: 'session', value: { sessionId: entry.sessionId, displayTitle: entry.title } });
      };

      const groupMenu = (row) => (event) => {
        openMenu(event, [
          { label: t('rename'), icon: 'rename', run: () => { setRenamingGroup(row.id); setRenameDraft(row.name); } },
          {
            label: t('remove'),
            icon: 'delete',
            danger: true,
            run: () => {
              if (typeof window.confirm === 'function' && !window.confirm(t('removeConfirm', { name: row.name }))) return;
              persist(withoutGroup(current, row.id));
            },
          },
        ]);
      };

      const workspaceMenu = (row) => (event) => {
        const items = [
          { label: t('newSession'), icon: 'open', run: () => runAction(() => props.startSession(row.id)) },
          { label: t('newGroup'), icon: 'group', run: () => { setCreatingFor(row.id); setCreateDraft(''); setCollapsedWorkspaces((value) => ({ ...value, [row.id]: false })); } },
        ];
        if (row.id !== UNGROUPED_WORKSPACE) {
          items.push({ label: t('archiveAllSessions'), icon: 'archive', run: () => runAction(() => props.archiveAllWorkspace(row.id, row.title ?? '', t)) });
          items.push({ separator: true });
          items.push({ label: t('editWorkspace'), icon: 'rename', run: () => runAction(() => props.editWorkspace(row.id)) });
          items.push({ label: t('deleteWorkspace'), icon: 'delete', danger: true, run: () => runAction(() => props.deleteWorkspace(row.id, row.title ?? '', t)) });
        }
        const target = row.id !== UNGROUPED_WORKSPACE && typeof row.path === 'string' && row.path !== ''
          ? { kind: 'workspace', value: { workspaceId: row.id, path: row.path, displayTitle: row.title ?? '' } }
          : null;
        openMenu(event, items, target);
      };

      /** Persist one inline Session rename through the Host route. */
      const submitSessionRename = (entry) => {
        const next = sessionRenameDraft.trim().replace(/\s+/g, ' ');
        if (next === '' || next.length > 200) {
          setError(t('renameSessionInvalid'));
          return;
        }
        if (next === entry.title) {
          setRenamingSession('');
          return;
        }
        runAction(async () => {
          await props.renameSession(entry.sessionId, next, t);
          setRenamingSession('');
        });
      };

      const renderSession = (entry) => {
        if (renamingSession === entry.sessionId) {
          return h('div', { key: entry.sessionId }, h('div', { className: 'dsh-sbg-inline' },
            h('input', {
              className: 'dsh-sbg-inlineInput',
              value: sessionRenameDraft,
              maxLength: 200,
              autoFocus: true,
              'aria-label': t('renameSession'),
              onChange: (event) => setSessionRenameDraft(event.target.value),
              onKeyDown: (event) => {
                if (event.key === 'Enter') submitSessionRename(entry);
                else if (event.key === 'Escape') setRenamingSession('');
              },
            }),
            h('button', { type: 'button', className: 'dsh-sbg-action', onClick: () => submitSessionRename(entry) }, '✓'),
            h('button', { type: 'button', className: 'dsh-sbg-action', onClick: () => setRenamingSession('') }, '×')));
        }
        // The row menu is the same one the "⋯" button opens; a right click on
        // any part of the row opens it in place instead of the browser menu.
        const openSessionMenu = sessionMenu(entry);
        const pinned = Array.isArray(workspaces?.pinnedSessionIds) && workspaces.pinnedSessionIds.includes(entry.sessionId);
        return h('div', {
          key: entry.sessionId,
          className: 'dsh-sbg-row',
          'data-level': 'session',
          onContextMenu: (event) => {
            event.preventDefault();
            openSessionMenu(event);
          },
        },
          h('span', { className: 'dsh-sbg-dot', 'data-state': entry.archived ? 'archived' : (entry.running ? 'running' : 'idle') }),
          renderSlot !== null && !entry.archived && !entry.running
            ? h('span', { className: 'dsh-sbg-slotLeading' }, renderSlot(RELAY_SLOT.rowLeading, { sessionId: entry.sessionId }))
            : null,
          h('span', {
            className: 'dsh-sbg-title',
            role: 'button',
            tabIndex: 0,
            title: entry.title,
            onClick: () => props.openSession(entry.sessionId),
            onKeyDown: (event) => { if (event.key === 'Enter') props.openSession(entry.sessionId); },
          }, entry.title),
          pinned ? h('span', { className: 'dsh-sbg-pin', title: t('pinSession'), 'aria-label': t('pinSession'), role: 'img' }, renderMenuIcon('pin')) : null,
          h('span', { className: 'dsh-sbg-meta' }, entry.time),
          renderSlot !== null
            ? h('span', { className: 'dsh-sbg-slotTrailing' }, renderSlot(RELAY_SLOT.rowTrailing, { sessionId: entry.sessionId }))
            : null,
          h('span', { className: 'dsh-sbg-actions' },
            h('button', { type: 'button', className: 'dsh-sbg-action', title: t('open'), 'aria-label': t('open'), onClick: sessionMenu(entry) }, '⋯')));
      };

      const renderGroup = (workspaceId, row) => {
        const collapsed = collapsedGroups[row.id] === true;
        const isFixed = row.id === UNGROUPED_KEY || row.id === ARCHIVED_KEY;
        const label = row.name !== null ? row.name : (row.id === ARCHIVED_KEY ? t('archived') : t('ungrouped'));
        const renaming = renamingGroup === row.id;
        return h('div', { key: row.id },
          renaming
            ? h('div', { className: 'dsh-sbg-inline' },
              h('input', {
                className: 'dsh-sbg-inlineInput',
                value: renameDraft,
                maxLength: MAX_GROUP_NAME,
                autoFocus: true,
                'aria-label': t('rename'),
                onChange: (event) => setRenameDraft(event.target.value),
                onKeyDown: (event) => {
                  if (event.key === 'Enter') {
                    persist(withRenamedGroup(current, row.id, renameDraft));
                    setRenamingGroup('');
                  } else if (event.key === 'Escape') {
                    setRenamingGroup('');
                  }
                },
              }),
              h('button', { type: 'button', className: 'dsh-sbg-action', onClick: () => { persist(withRenamedGroup(current, row.id, renameDraft)); setRenamingGroup(''); } }, '✓'),
              h('button', { type: 'button', className: 'dsh-sbg-action', onClick: () => setRenamingGroup('') }, '×'))
            : h('div', {
              className: 'dsh-sbg-row',
              'data-level': 'group',
              onContextMenu: (event) => { event.preventDefault(); groupMenu(row)(event); },
            },
              h('span', {
                className: 'dsh-sbg-chevron',
                role: 'button',
                'aria-label': label,
                onClick: () => setCollapsedGroups((value) => ({ ...value, [row.id]: !collapsed })),
              }, collapsed ? '▶' : '▼'),
              h('span', { className: 'dsh-sbg-glyph' }, FOLDER),
              h('span', { className: 'dsh-sbg-title' }, label),
              h('span', { className: 'dsh-sbg-count' }, String(row.sessions.length)),
              isFixed
                ? null
                : h('span', { className: 'dsh-sbg-actions' },
                  h('button', { type: 'button', className: 'dsh-sbg-action', title: t('more'), 'aria-label': t('more'), onClick: groupMenu(row) }, '⋯'))),
          collapsed ? null : row.sessions.map(renderSession),
          row.sessions.length === 0 && !collapsed
            ? h('div', { className: 'dsh-sbg-empty' }, t('empty'))
            : null);
      };

      const renderWorkspace = (row) => {
        const collapsed = collapsedWorkspaces[row.id] === true;
        const creating = creatingFor === row.id;
        return h('div', { key: row.id },
          h('div', {
            className: 'dsh-sbg-row',
            'data-level': 'workspace',
            onContextMenu: (event) => { event.preventDefault(); workspaceMenu(row)(event); },
          },
            h('span', {
              className: 'dsh-sbg-chevron',
              role: 'button',
              'aria-label': row.title,
              onClick: () => setCollapsedWorkspaces((value) => ({ ...value, [row.id]: !collapsed })),
            }, collapsed ? '▶' : '▼'),
            h('span', { className: 'dsh-sbg-glyph' }, FOLDER),
            h('span', { className: 'dsh-sbg-title' }, row.title !== null && row.title !== undefined ? row.title : t('ungroupedWorkspace')),
            h('span', { className: 'dsh-sbg-count' }, String(row.total)),
            h('span', { className: 'dsh-sbg-actions' },
              h('button', { type: 'button', className: 'dsh-sbg-action', title: t('newSession'), 'aria-label': t('newSession'), onClick: () => runAction(() => props.startSession(row.id)) }, '+'),
              h('button', { type: 'button', className: 'dsh-sbg-action', title: t('newGroup'), 'aria-label': t('newGroup'), onClick: workspaceMenu(row) }, '⋯'))),
          collapsed ? null : row.groups.map((group) => renderGroup(row.id, group)),
          collapsed ? null : (creating
            ? h('div', { className: 'dsh-sbg-inline' },
              h('input', {
                className: 'dsh-sbg-inlineInput',
                value: createDraft,
                maxLength: MAX_GROUP_NAME,
                autoFocus: true,
                placeholder: t('newGroup'),
                'aria-label': t('newGroup'),
                onChange: (event) => setCreateDraft(event.target.value),
                onKeyDown: (event) => {
                  if (event.key === 'Enter') {
                    if (withAddedGroup(current, row.id, createDraft) === undefined) { setError(t('nameInvalid')); return; }
                    persist(withAddedGroup(current, row.id, createDraft));
                    setCreatingFor('');
                    setCreateDraft('');
                  } else if (event.key === 'Escape') {
                    setCreatingFor('');
                  }
                },
              }),
              h('button', { type: 'button', className: 'dsh-sbg-action', onClick: () => { persist(withAddedGroup(current, row.id, createDraft)); setCreatingFor(''); setCreateDraft(''); } }, '✓'),
              h('button', { type: 'button', className: 'dsh-sbg-action', onClick: () => setCreatingFor('') }, '×'))
            : null));
      };

      /**
       * Render our own menu rows, then the official context-menu actions other plugins contribute
       * (resolved through ctx.contextMenus.resolve). Our trailing dangerous action stays last.
       * @param menuState - open menu state with `items` and appended `extras`.
       * @returns menu row nodes.
       */
      const renderMenuRows = (menuState) => {
        const items = Array.isArray(menuState.items) ? menuState.items : [];
        const extras = Array.isArray(menuState.extras) ? menuState.extras : [];
        const nodes = [];
        let lastWasSeparator = false;
        const pushSeparator = (key) => {
          if (nodes.length === 0 || lastWasSeparator) return;
          nodes.push(h('div', { key, className: 'dsh-sbg-menuSep' }));
          lastWasSeparator = true;
        };
        const pushItem = (item, key) => {
          if (item === null || typeof item !== 'object') return;
          if (item.separator === true) { pushSeparator(`sep-${key}`); return; }
          nodes.push(h('button', {
            key: `item-${key}`,
            type: 'button',
            className: 'dsh-sbg-menuItem',
            'data-danger': item.danger === true ? 'true' : undefined,
            onClick: () => { setMenu(null); item.run(); },
          }, renderMenuIcon(item.icon), h('span', { className: 'dsh-sbg-menuLabel' }, item.label)));
          lastWasSeparator = false;
        };
        const resolvedIcon = (icon) => {
          if (icon === null || typeof icon !== 'object') return null;
          if (typeof icon.src === 'string' && icon.src !== '') return h('img', { className: 'dsh-sbg-menuImg', src: icon.src, alt: '', 'aria-hidden': true });
          const aliases = { 'open-in-app.application': 'open' };
          return renderMenuIcon(aliases[icon.key]);
        };
        const pushResolvedRow = (view, depth) => {
          if (view === null || typeof view !== 'object' || typeof view.label !== 'string') return;
          if (view.separatorBefore === true) pushSeparator(`xsep-${view.id}`);
          if (Array.isArray(view.children) && view.children.length > 0) {
            nodes.push(h('div', { key: `xgroup-${view.id}`, className: 'dsh-sbg-menuGroup' },
              resolvedIcon(view.icon), h('span', { className: 'dsh-sbg-menuLabel' }, view.label)));
            lastWasSeparator = false;
            for (const child of view.children) pushResolvedRow(child, depth + 1);
            return;
          }
          nodes.push(h('button', {
            key: `x-${view.id}`,
            type: 'button',
            className: 'dsh-sbg-menuItem',
            'data-danger': view.danger === true ? 'true' : undefined,
            'data-depth': depth > 0 ? String(depth) : undefined,
            disabled: view.disabled === true,
            onClick: () => selectExtraMenu(view.id),
          }, resolvedIcon(view.icon), h('span', { className: 'dsh-sbg-menuLabel' }, view.label)));
          lastWasSeparator = false;
        };
        const last = items[items.length - 1];
        const lastIsDanger = last !== undefined && last.separator !== true && last.danger === true;
        const head = lastIsDanger ? items.slice(0, -1) : items;
        const tail = lastIsDanger ? [last] : [];
        for (let index = 0; index < head.length; index += 1) pushItem(head[index], String(index));
        if (extras.length > 0) {
          pushSeparator('extra-leading-sep');
          for (const view of extras) pushResolvedRow(view, 0);
          pushSeparator('extra-trailing-sep');
        }
        for (let index = 0; index < tail.length; index += 1) pushItem(tail[index], `tail-${index}`);
        return nodes;
      };

      if (!wide) return null;
      return h('div', { className: 'dsh-sbg-root' },
        h('div', { className: 'dsh-sbg-toolbar' },
          h('input', {
            className: 'dsh-sbg-filter',
            type: 'search',
            value: filter,
            placeholder: t('filter'),
            'aria-label': t('filter'),
            onChange: (event) => setFilter(event.target.value),
          }),
          h('label', { className: 'dsh-sbg-toggle' },
            h('input', {
              type: 'checkbox',
              checked: showArchived,
              onChange: (event) => {
                const next = event.target.checked;
                setShowArchived(next);
                persist(withPreference(current, 'showArchived', next));
              },
            }),
            t('showArchived')),
          h('span', { className: 'dsh-sbg-toolbarBtns' },
            h('button', {
              type: 'button',
              className: 'dsh-sbg-iconBtn',
              title: t('addWorkspace'),
              'aria-label': t('addWorkspace'),
              disabled: directoryFlow.open || directoryFlow.busy,
              onClick: requestAddWorkspace,
            }, '＋'),
            renderSlot !== null
              ? h('span', { className: 'dsh-sbg-slotHeader' }, renderSlot(RELAY_SLOT.headerAction, headerActionOwner))
              : null,
            h('button', {
              type: 'button',
              className: 'dsh-sbg-iconBtn',
              title: t('refreshData'),
              'aria-label': t('refreshData'),
              disabled: refreshing,
              onClick: refreshData,
            }, '⟳'),
            h('button', {
              type: 'button',
              className: 'dsh-sbg-iconBtn',
              title: t('reloadPage'),
              'aria-label': t('reloadPage'),
              onClick: () => window.location.reload(),
            }, '↻'))),
        error !== '' ? h('div', { className: 'dsh-sbg-error' }, error) : null,
        loading && doc === null ? h('div', { className: 'dsh-sbg-empty' }, t('loading')) : null,
        h('div', {
          className: 'dsh-sbg-list',
          ref: (node) => {
            try {
              sectionScroller?.bindScrollerRef?.(node);
            } catch { /* optional scroll handoff */ }
          },
        },
        tree.rows.length === 0 ? h('div', { className: 'dsh-sbg-empty' }, t('empty')) : tree.rows.map(renderWorkspace)),
        renderSlot !== null ? renderSlot(RELAY_SLOT.directoryFlow, directoryFlowOwner) : null,
        menu === null ? null : ReactDOM.createPortal(
          h(React.Fragment, null,
            h('div', { className: 'dsh-sbg-backdrop', onMouseDown: () => setMenu(null) }),
            h('div', {
              className: 'dsh-sbg-menu',
              style: (() => {
                const extras = Array.isArray(menu.extras) ? menu.extras : [];
                const rows = menu.items.length + (extras.length > 0 ? countMenuExtraRows(extras) + 2 : 0);
                const position = menuPosition(menu.anchorX, menu.anchorY, rows, window.innerWidth, window.innerHeight);
                return { left: `${position.x}px`, top: `${position.y}px` };
              })(),
              onMouseDown: (event) => event.stopPropagation(),
            },
            renderMenuRows(menu))),
          document.body));
    }

    /**
     * Mount styles, dictionaries, and the sidebar browser occupant.
     * @param ctx - the browser plugin context.
     */
    function apply(ctx) {
      if (typeof document === 'undefined') return;
      const style = document.createElement('style');
      style.dataset.plugin = NS;
      style.textContent = CSS;
      document.head.appendChild(style);
      ctx.effect(() => () => { style.remove(); }, 'sidebar-groups: owned styles');
      ctx.effect(() => {
        const disposers = Object.entries(DICTS).map(([locale, dict]) => ctx.locale.register(NS, locale, dict));
        return () => { for (const dispose of disposers.reverse()) dispose(); };
      }, 'sidebar-groups: dictionaries');

      /** Reading-status service. DSH 0.4 keys associated services with ':' (legacy '.' stays as fallback). */
      const sessionStatusService = () => ctx.get('uiSession:sessionStatus') ?? ctx.get('uiSession.sessionStatus') ?? ctx.get('uiSession')?.sessionStatus;

      const sessionActions = {
        /** Reading-status service used for the read/unread menu item (host-agnostic lookup). */
        sessionReadState: (sessionId) => {
          const status = sessionStatusService();
          if (status === undefined || typeof status.getSnapshot !== 'function') return null;
          const snapshot = status.getSnapshot();
          const record = snapshot !== null && typeof snapshot.get === 'function' ? snapshot.get(sessionId) : undefined;
          const ready = status.readingReady !== undefined && typeof status.readingReady.getSnapshot === 'function'
            ? status.readingReady.getSnapshot() === true
            : false;
          return { ready, unread: record !== undefined && record !== null && record.completionUnread === true };
        },
        openSession: (sessionId) => {
          try {
            ctx.get('uiWorkspace')?.openSession?.(sessionId);
          } catch { /* navigation is best-effort */ }
          try {
            ctx.get('layout')?.selectPanel?.('conversation');
          } catch { /* navigation is best-effort */ }
        },
        startSession: (workspaceId, options) => {
          const api = ctx.get('uiWorkspace');
          if (api === undefined || typeof api.startSession !== 'function') throw new Error('uiWorkspace service is unavailable');
          api.startSession(workspaceId === UNGROUPED_WORKSPACE ? undefined : workspaceId, options);
        },
        /** Open the official 0.4 Edit workspace dialog (rename + manage its folders). */
        editWorkspace: (workspaceId) => {
          const api = ctx.get('uiWorkspace');
          if (api === undefined || typeof api.editProject !== 'function') throw new Error('editing workspaces requires DSH 0.4 or later');
          api.editProject(workspaceId);
        },
        /** Delete a Workspace registration (never its Sessions or files) through the official client service. */
        deleteWorkspace: async (workspaceId, title, translate) => {
          const confirmText = translate('deleteWorkspaceConfirm', { name: title });
          if (typeof window.confirm === 'function' && !window.confirm(confirmText)) return;
          const api = ctx.get('workspaces');
          if (api === undefined || typeof api.delete !== 'function') throw new Error('workspaces service is unavailable');
          await api.delete(workspaceId);
        },
        /** Pick an existing directory with the official picker and adopt it as a Workspace. */
        addWorkspace: async () => {
          const ui = ctx.get('uiWorkspace');
          const api = ctx.get('workspaces');
          if (ui === undefined || typeof ui.pickDirectory !== 'function') throw new Error('the directory picker is unavailable');
          if (api === undefined || typeof api.create !== 'function') throw new Error('workspaces service is unavailable');
          const path = await ui.pickDirectory();
          if (typeof path !== 'string' || path === '') return;
          await api.create({ path });
        },
        /** Create an official Workspace for an absolute directory path (header actions and directory flow). */
        createWorkspace: async (path) => {
          const api = ctx.get('workspaces');
          if (api === undefined || typeof api.create !== 'function') throw new Error('workspaces service is unavailable');
          return await api.create({ path });
        },
        /** Whether our relayed directory-flow slot has an occupant (the adaptive picker). */
        hasDirectoryFlow: () => {
          try {
            return ctx.slots.entriesOfSlot(RELAY_SLOT.directoryFlow).length > 0;
          } catch { return false; }
        },
        /** Resolve the official context-menu contributions for a captured target. */
        resolveContextMenu: (target) => {
          const api = ctx.get('contextMenus');
          if (api === undefined || typeof api.resolve !== 'function') return null;
          try { return api.resolve(target); } catch { return null; }
        },
        /** Archive every Session of one Workspace through the official UiWorkspace service. */
        archiveAllWorkspace: async (workspaceId, title, translate) => {
          if (typeof window.confirm === 'function' && !window.confirm(translate('archiveAllConfirm', { name: title }))) return;
          const api = ctx.get('uiWorkspace');
          if (api === undefined || typeof api.archiveAllSessions !== 'function') throw new Error('uiWorkspace service is unavailable');
          await api.archiveAllSessions(workspaceId);
        },
        archiveSession: async (sessionId) => {
          const api = ctx.get('uiWorkspace');
          if (api === undefined || typeof api.archiveSession !== 'function') throw new Error('uiWorkspace service is unavailable');
          await api.archiveSession(sessionId);
        },
        unarchiveSession: async (sessionId) => {
          const api = ctx.get('uiWorkspace');
          if (api === undefined || typeof api.unarchiveSession !== 'function') throw new Error('uiWorkspace service is unavailable');
          await api.unarchiveSession(sessionId);
        },
        deleteSession: async (sessionId, title, translate, archived) => {
          const api = ctx.get('uiWorkspace');
          if (api === undefined) throw new Error('uiWorkspace service is unavailable');
          const confirmText = archived === true
            ? translate('deleteConfirm', { title })
            : translate('deleteConfirmActive', { title });
          if (typeof window.confirm === 'function' && !window.confirm(confirmText)) return;
          try {
            await api.archiveSession(sessionId, { stopActivity: true });
          } catch { /* already archived, or the stop cannot start; the Host checks again */ }
          let response;
          try {
            response = await fetch(DELETE_ROUTE, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              credentials: 'same-origin',
              body: JSON.stringify({ sessionId }),
            });
          } catch {
            throw new Error(translate('deleteFailed', { message: 'network' }));
          }
          let payload = null;
          try {
            payload = await response.json();
          } catch { /* fall through */ }
          if (!response.ok) {
            const code = payload && payload.error && typeof payload.error.code === 'string'
              ? payload.error.code
              : `HTTP ${response.status}`;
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
                    : 'deleteFailed';
            throw new Error(translate(key, { code, message: code }));
          }
          try {
            await ctx.get('sessions')?.refresh?.();
          } catch { /* the list re-streams on its own */ }
        },
        renameSession: async (sessionId, title, translate) => {
          let response;
          try {
            response = await fetch(RENAME_ROUTE, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              credentials: 'same-origin',
              body: JSON.stringify({ sessionId, title }),
            });
          } catch {
            throw new Error(translate('renameFailed', { message: 'network' }));
          }
          let payload = null;
          try {
            payload = await response.json();
          } catch { /* fall through */ }
          if (!response.ok) {
            const code = payload && payload.error && typeof payload.error.code === 'string'
              ? payload.error.code
              : `HTTP ${response.status}`;
            const key = code === 'session/not-found'
              ? 'errMissing'
              : code === 'invalid-title' || code === 'invalid-session'
                ? 'renameSessionInvalid'
                : 'renameFailed';
            throw new Error(translate(key, { message: code }));
          }
          try {
            await ctx.get('sessions')?.refresh?.();
          } catch { /* the list re-streams on its own */ }
        },
        pinSession: async (sessionId, pinned, translate) => {
          let response;
          try {
            response = await fetch(PIN_ROUTE, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              credentials: 'same-origin',
              body: JSON.stringify({ sessionId, pinned }),
            });
          } catch {
            throw new Error(translate('actionFailed', { message: 'network' }));
          }
          let payload = null;
          try {
            payload = await response.json();
          } catch { /* fall through */ }
          if (!response.ok) {
            const code = payload && payload.error && typeof payload.error.code === 'string'
              ? payload.error.code
              : `HTTP ${response.status}`;
            throw new Error(translate('actionFailed', { message: code }));
          }
        },
        markSession: async (sessionId, unread) => {
          const status = sessionStatusService();
          if (status === undefined || typeof status.mark !== 'function') throw new Error('session status service is unavailable');
          await status.mark(sessionId, unread);
        },
        forkSession: async (sessionId) => {
          const api = ctx.get('uiWorkspace');
          if (api === undefined || typeof api.forkSession !== 'function') throw new Error('uiWorkspace service is unavailable');
          await api.forkSession(sessionId);
        },
        copySessionId: async (sessionId) => {
          if (typeof navigator === 'undefined' || navigator.clipboard === undefined || typeof navigator.clipboard.writeText !== 'function') {
            throw new Error('clipboard is unavailable');
          }
          await navigator.clipboard.writeText(sessionId);
        },
        refreshSessions: async () => {
          try {
            await ctx.get('sessions')?.refresh?.();
          } catch { /* the stream keeps the list current */ }
        },
        reloadGroups: () => loadDocument(),
      };

      ctx.slots.inject('sidebar.workspaces', () => {
        const disposeOccupant = ctx.slots.register({
          name: 'sidebar.workspaces',
          priority: -1,
          locale: NS,
          children: RELAY_DECLARATIONS,
          inject: () => ({ ...sessionActions }),
        }, SidebarBrowser);
        const stopRelays = installSlotRelays(ctx);
        return () => { stopRelays(); disposeOccupant(); };
      });
    }

    return {
      inject: ['slots', 'locale'],
      apply,
      __testing: {
        emptyDocument,
        normalizeDocument,
        withAddedGroup,
        withRenamedGroup,
        withoutGroup,
        withAssignment,
        withPreference,
        buildTree,
        relativeTime,
        menuPosition,
        extraMenuViews,
        countMenuExtraRows,
        relayRegistration,
      },
    };
  },
});
