/** Browser-half tests: three-level tree logic, mutations, and registration. */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

const source = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')

/** Copy a VM-realm value into this realm for strict structural assertions. */
function plain(value) {
  return JSON.parse(JSON.stringify(value))
}

/** Load the bundle in a private context and build its factory exports. */
function loadBundle() {
  let definition
  const window = {
    __ModuleLoader__: { load: (value) => { definition = value } },
    confirm: () => true,
    alert: () => {},
    addEventListener() {},
    removeEventListener() {},
  }
  const style = { dataset: {}, textContent: '', remove() {} }
  const document = { createElement: () => style, head: { appendChild() {} } }
  runInNewContext(source, { window, document, fetch: async () => new Response('{}'), console })
  const React = {
    Fragment: Symbol('fragment'),
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {},
    useRef: (value) => ({ current: value ?? null }),
  }
  const ReactDOM = { createPortal: (node) => node }
  const exports = definition.factory((id) => {
    if (id === 'react') return React
    if (id === 'react-dom') return ReactDOM
    throw new Error(`unexpected module ${id}`)
  })
  return { exports, definition }
}

/** Two Workspaces with Sessions, one archived, one pinned, plus an orphan. */
function fixture() {
  return {
    workspaces: {
      items: [
        { workspaceId: 'ws-1', path: 'D:\\dsh', title: 'dsh', sessionIds: ['session-a', 'session-b'] },
        { workspaceId: 'ws-2', path: 'D:\\other', title: 'other', sessionIds: ['session-c'] },
      ],
      archivedSessionIds: ['session-b'],
      pinnedSessionIds: ['session-c'],
    },
    sessions: {
      ids: ['session-a', 'session-b', 'session-c', 'session-sub', 'session-blank', 'session-orphan'],
      byId: {
        'session-a': { displayTitle: 'A', updatedAt: 300, running: true },
        'session-b': { displayTitle: 'B', updatedAt: 200 },
        'session-c': { displayTitle: 'C', updatedAt: 100 },
        'session-sub': { displayTitle: 'child', updatedAt: 400, origin: 'subagent' },
        'session-blank': { displayTitle: '新会话', updatedAt: 500, blank: true },
        'session-orphan': { displayTitle: 'D', updatedAt: 50 },
      },
    },
  };
}

/** Group document with one group in each Workspace. */
function groupsDoc() {
  return {
    version: 1,
    revision: 3,
    groups: [
      { id: 'g-a', workspaceId: 'ws-1', name: '复习', order: 1 },
      { id: 'g-b', workspaceId: 'ws-2', name: '工具', order: 2 },
    ],
    assignments: { 'session-a': 'g-a', 'session-c': 'g-b' },
  };
}

test('bundle registers a lazy factory whose id equals the package name', () => {
  const { definition, exports } = loadBundle()
  assert.equal(definition.id, 'dsh-sidebar-groups')
  assert.equal(typeof exports.apply, 'function')
  assert.deepEqual([...exports.inject].sort(), ['locale', 'slots'])
})

test('registers a lower-priority occupant of the single sidebar.workspaces slot', () => {
  const { exports } = loadBundle()
  const registered = []
  const injected = []
  const ctx = {
    effect: (callback) => { callback(); return () => {} },
    get: () => undefined,
    locale: { register: () => () => {} },
    slots: {
      inject: (name, callback) => { injected.push(name); callback(); return () => {} },
      register: (registration, component) => { registered.push({ registration, component }); return () => {} },
    },
  }
  exports.apply(ctx)
  assert.deepEqual(injected, ['sidebar.workspaces'])
  assert.equal(registered.length, 1)
  const { registration, component } = registered[0]
  assert.equal(registration.name, 'sidebar.workspaces')
  assert.equal(registration.priority, -1)
  assert.equal(registration.locale, 'dsh-sidebar-groups')
  assert.equal(typeof component, 'function')
  assert.deepEqual(Object.keys(registration.children).sort(), [
    'sidebar-groups.relay.directoryFlow',
    'sidebar-groups.relay.header.action',
    'sidebar-groups.relay.session.row.leading',
    'sidebar-groups.relay.session.row.trailing',
  ])
  assert.equal(registration.children['sidebar-groups.relay.header.action'].kind, 'list')
  assert.equal(registration.children['sidebar-groups.relay.directoryFlow'].kind, 'single')
  assert.equal(registration.children['sidebar-groups.relay.session.row.leading'].inline, true)
  assert.equal(registration.children['sidebar-groups.relay.session.row.trailing'].inline, true)
  const props = registration.inject()
  for (const key of ['openSession', 'startSession', 'archiveSession', 'unarchiveSession', 'deleteSession', 'refreshSessions', 'reloadGroups', 'createWorkspace', 'hasDirectoryFlow', 'resolveContextMenu']) {
    assert.equal(typeof props[key], 'function', `missing injected ${key}`)
  }
})

test('relays official sidebar extension winners into our own slots and withdraws stale mirrors', () => {
  const { exports } = loadBundle()
  const registrations = []
  const source = {}
  const listeners = []
  const Header = function Header() {}
  const Flow = function Flow() {}
  const Leading = function Leading() {}
  const Skipped = function Skipped() {}
  const Trailing = function Trailing() {}
  const headerInject = () => ({ face: true })
  const leadingInject = () => ({ catalog: true })
  source['sidebar.workspaces.header.action'] = [
    { component: Header, options: { id: 'exec-host.add', order: 25 }, locale: 'exec-host', inject: headerInject },
  ]
  source['sidebar.workspaces.directoryFlow'] = [{ component: Flow, options: {} }]
  source['sidebar.session.row.leading'] = [
    { component: Leading, options: { id: 'schedule-mark', order: 10 }, locale: 'schedule', inject: leadingInject },
    { component: Skipped, options: { id: 'with-children' }, children: { 'child.slot': { kind: 'list', scope: 'root' } } },
  ]
  const ctx = {
    effect: (callback) => { callback(); return () => {} },
    get: () => undefined,
    locale: { register: () => () => {} },
    on: (name, listener) => { if (name === 'slots/changed') listeners.push(listener); return () => {} },
    slots: {
      inject: (name, callback) => { callback(); return () => {} },
      register: (registration, component) => {
        const record = { registration, component, disposed: false }
        registrations.push(record)
        return () => { record.disposed = true }
      },
      entriesOfSlot: (name) => source[name] ?? [],
    },
  }
  exports.apply(ctx)
  const main = registrations.find((record) => record.registration.name === 'sidebar.workspaces')
  assert.ok(main, 'the sidebar occupant registers first')
  const mirrors = (name) => registrations.filter((record) => record.registration.name === name && record !== main)
  const header = mirrors('sidebar-groups.relay.header.action')
  assert.equal(header.length, 1)
  assert.equal(header[0].component, Header)
  assert.equal(header[0].registration.id, 'exec-host.add')
  assert.equal(header[0].registration.order, 25)
  assert.equal(header[0].registration.locale, 'exec-host')
  assert.equal(header[0].registration.inject, headerInject)
  assert.equal(mirrors('sidebar-groups.relay.directoryFlow').length, 1)
  assert.equal(mirrors('sidebar-groups.relay.directoryFlow')[0].component, Flow)
  assert.equal(mirrors('sidebar-groups.relay.directoryFlow')[0].registration.id, undefined)
  const leading = mirrors('sidebar-groups.relay.session.row.leading')
  assert.equal(leading.length, 1, 'entries that declare child slots are not mirrored')
  assert.equal(leading[0].component, Leading)
  assert.equal(mirrors('sidebar-groups.relay.session.row.trailing').length, 0)
  // A source winner leaving withdraws its mirror; a new trailing winner is mirrored.
  source['sidebar.session.row.leading'] = []
  source['sidebar.session.row.trailing'] = [{ component: Trailing, options: { id: 'forge-panel.row', order: 10 }, locale: 'forge-panel' }]
  for (const listener of listeners) {
    listener('sidebar.session.row.leading')
    listener('sidebar.session.row.trailing')
  }
  assert.equal(leading[0].disposed, true)
  const trailing = mirrors('sidebar-groups.relay.session.row.trailing')
  assert.equal(trailing.length, 1)
  assert.equal(trailing[0].component, Trailing)
  assert.equal(trailing[0].registration.locale, 'forge-panel')
})

test('relayRegistration copies the official registration shape and refuses unsafe entries', () => {
  const { exports } = loadBundle()
  const relay = exports.__testing.relayRegistration
  const component = () => null
  const inject = () => ({})
  const list = relay('list', 'relay.slot', { component, options: { id: 'mark', order: 10 }, locale: 'schedule', inject })
  assert.equal(list.name, 'relay.slot')
  assert.equal(list.id, 'mark')
  assert.equal(list.order, 10)
  assert.equal(list.locale, 'schedule')
  assert.equal(list.inject, inject)
  assert.equal(relay('single', 'relay.slot', { component, options: {} }).name, 'relay.slot')
  assert.equal(relay('list', 'relay.slot', { component, options: {} }), null, 'list entries need an id')
  assert.equal(relay('single', 'relay.slot', { component, options: {}, children: {} }), null)
  assert.equal(relay('single', 'relay.slot', { component, options: {}, store: {} }), null)
  assert.equal(relay('single', 'relay.slot', { options: {} }), null)
})

test('extraMenuViews keeps third-party actions and drops the official actions our menu already has', () => {
  const { exports } = loadBundle()
  const keep = exports.__testing.extraMenuViews
  const session = keep('session', [
    { id: 'session.pin/pin', label: 'Pin' },
    { id: 'session.archive/archive', label: 'Archive' },
    { id: 'open-in-app.openWith/openWith', label: 'Open in', children: [{ id: 'open-in-app.openWith/openWith/app:vscode' }] },
  ])
  assert.deepEqual(plain(session.map((view) => view.id)), ['open-in-app.openWith/openWith'])
  const workspace = keep('workspace', [
    { id: 'workspace.edit/edit' },
    { id: 'workspace.delete/delete' },
    { id: 'workspace.archiveAllSessions/archiveAllSessions' },
    { id: 'open-in-app.workspace/openFolder' },
  ])
  assert.deepEqual(plain(workspace.map((view) => view.id)), ['open-in-app.workspace/openFolder'])
  assert.deepEqual(plain(keep('session', null)), [])
  assert.deepEqual(plain(keep('session', [{ label: 'no id' }])), [])
  assert.deepEqual(plain(keep('other', [{ id: 'x/y' }]).map((view) => view.id)), ['x/y'])
})

test('buildTree renders Workspace → group → Session and keeps per-Workspace groups', () => {
  const { exports } = loadBundle()
  const view = exports.__testing.buildTree(groupsDoc(), fixture().workspaces, fixture().sessions, {
    showArchived: true,
    filter: '',
    now: 1000,
    formatTime: (value) => String(value),
  })
  const rows = plain(view.rows)
  assert.deepEqual(rows.map((row) => row.id), ['ws-1', 'ws-2', '__unassigned__'])
  const first = rows[0]
  assert.equal(first.title, 'dsh')
  assert.deepEqual(first.groups.map((group) => group.id), ['g-a', '__ungrouped__', '__archived__'])
  assert.deepEqual(first.groups[0].sessions.map((entry) => entry.sessionId), ['session-a'])
  assert.deepEqual(first.groups[1].sessions.map((entry) => entry.sessionId), [])
  assert.deepEqual(first.groups[2].sessions.map((entry) => entry.sessionId), ['session-b'])
  assert.equal(first.groups[2].sessions[0].archived, true)
  const second = rows[1]
  assert.deepEqual(second.groups[0].sessions.map((entry) => entry.sessionId), ['session-c'])
  assert.equal(second.groups[0].sessions[0].pinned, true)
  assert.deepEqual(rows[2].groups[0].sessions.map((entry) => entry.sessionId), ['session-orphan'])
})

test('buildTree hides archived Sessions and subagent/blank rows by default', () => {
  const { exports } = loadBundle()
  const view = exports.__testing.buildTree(groupsDoc(), fixture().workspaces, fixture().sessions, {
    showArchived: false,
    filter: '',
    now: 1000,
    formatTime: () => '',
  })
  const rows = plain(view.rows)
  const ids = rows.flatMap((row) => row.groups.flatMap((group) => group.sessions.map((entry) => entry.sessionId)))
  assert.ok(!ids.includes('session-b'), 'archived Session must be hidden')
  assert.ok(!ids.includes('session-sub'), 'subagent Session must be hidden')
  assert.ok(!ids.includes('session-blank'), 'blank Session must be hidden')
  assert.ok(!rows[0].groups.some((group) => group.id === '__archived__'), 'archived bucket only with showArchived')
})

test('buildTree filters by title and places a non-member Session under the ungrouped Workspace', () => {
  const { exports } = loadBundle()
  const view = exports.__testing.buildTree(groupsDoc(), fixture().workspaces, fixture().sessions, {
    showArchived: true,
    filter: 'd',
    now: 1000,
    formatTime: () => '',
  })
  const rows = plain(view.rows)
  const titles = rows.flatMap((row) => row.groups.flatMap((group) => group.sessions.map((entry) => entry.title)))
  assert.deepEqual(titles, ['D'])
  assert.equal(rows[rows.length - 1].id, '__unassigned__')
})

test('group mutations validate names per Workspace and keep assignments consistent', () => {
  const { exports } = loadBundle()
  const helpers = exports.__testing
  let doc = helpers.emptyDocument()
  doc = helpers.withAddedGroup(doc, 'ws-1', ' 复习 ')
  assert.equal(doc.groups[0].name, '复习')
  assert.equal(doc.groups[0].workspaceId, 'ws-1')
  assert.equal(helpers.withAddedGroup(doc, 'ws-1', '复习'), undefined)
  assert.equal(helpers.withAddedGroup(doc, 'ws-2', '复习').groups.length, 2)
  assert.equal(helpers.withAddedGroup(doc, 'ws-1', ''), undefined)
  assert.equal(helpers.withAddedGroup(doc, 'ws-1', 'x'.repeat(81)), undefined)

  const id = doc.groups[0].id
  const renamed = helpers.withRenamedGroup(doc, id, '复习二')
  assert.equal(renamed.groups[0].name, '复习二')
  assert.equal(helpers.withRenamedGroup(doc, id, ' '), undefined)

  doc = helpers.withAssignment(doc, 'session-a', id)
  assert.deepEqual(plain(doc.assignments), { 'session-a': id })
  assert.deepEqual(plain(helpers.withAssignment(doc, 'session-a', 'nope').assignments), {})
  doc = helpers.withAssignment(doc, 'session-c', id)
  const cleaned = helpers.withoutGroup(doc, id)
  assert.deepEqual(plain(cleaned.groups.map((group) => group.id)), [])
  assert.deepEqual(plain(cleaned.assignments), {})
})

test('relativeTime is localized through the translator', () => {
  const { exports } = loadBundle()
  const translate = (key, values) => (values === undefined ? key : `${key}:${JSON.stringify(values)}`)
  assert.equal(exports.__testing.relativeTime(1000 * 1000, 1000 * 1000 + 5000, translate), 'justNow')
  assert.match(exports.__testing.relativeTime(1000 * 1000, 1000 * 1000 + 5 * 60 * 1000, translate), /^minutesAgo:\{"n":5\}$/)
  assert.match(exports.__testing.relativeTime(1000 * 1000, 1000 * 1000 + 3 * 3600 * 1000, translate), /^hoursAgo:\{"n":3\}$/)
  assert.match(exports.__testing.relativeTime(1000 * 1000, 1000 * 1000 + 2 * 86400 * 1000, translate), /^daysAgo:\{"n":2\}$/)
})

test('menuPosition keeps the portal menu beside the pointer and inside the window', () => {
  const { exports } = loadBundle()
  const position = exports.__testing.menuPosition
  assert.deepEqual(plain(position(400, 500, 3, 1200, 900)), { x: 404, y: 504 })
  assert.deepEqual(plain(position(1190, 880, 2, 1200, 900)), { x: 992, y: 820 })
  assert.deepEqual(plain(position(-15, -20, 1, 300, 200)), { x: 8, y: 8 })
  assert.deepEqual(plain(position(10, 10, 0, 200, 120)), { x: 8, y: 14 })
})

test('the showArchived preference survives a document round-trip', () => {
  const { exports } = loadBundle()
  const helpers = exports.__testing
  const shown = helpers.withPreference(helpers.emptyDocument(), 'showArchived', true)
  assert.deepEqual(plain(shown.preferences), { showArchived: true })
  assert.deepEqual(plain(helpers.normalizeDocument(shown).preferences), { showArchived: true })
  const hidden = helpers.withPreference(shown, 'showArchived', false)
  assert.deepEqual(plain(hidden.preferences), { showArchived: false })
  assert.deepEqual(plain(helpers.normalizeDocument(hidden).preferences), { showArchived: false })
  assert.deepEqual(plain(helpers.normalizeDocument({}).preferences), {})
  assert.deepEqual(plain(helpers.normalizeDocument({ preferences: { showArchived: 'yes' } }).preferences), {})
})

test('bundle stays on theme tokens and the shared React copy', () => {
  assert.match(source, /window\.__ModuleLoader__\.load\(/)
  assert.match(source, /sidebar\.workspaces/)
  assert.match(source, /api\/sidebar-groups/)
  assert.match(source, /api\/session\.delete/)
  assert.match(source, /refreshData/)
  assert.match(source, /reloadPage/)
  assert.match(source, /location\.reload/)
  assert.match(source, /archiveDelete/)
  assert.match(source, /deleteConfirmActive/)
  assert.match(source, /session-missing/)
  assert.match(source, /renameSession/)
  assert.match(source, /api\/session\.rename/)
  assert.match(source, /renameSessionInvalid/)
  assert.match(source, /onContextMenu/)
  assert.match(source, /preventDefault/)
  assert.match(source, /pinSession/)
  assert.match(source, /forkSession/)
  assert.match(source, /copySessionId/)
  assert.match(source, /sessionReadState/)
  assert.match(source, /ICON_PATHS/)
  assert.match(source, /renderMenuIcon/)
  assert.match(source, /dsh-sbg-menuIcon/)
  assert.match(source, /dsh-sbg-pin/)
  assert.match(source, /uiSession:sessionStatus/)
  assert.match(source, /editProject/)
  assert.match(source, /editWorkspace/)
  assert.match(source, /deleteWorkspace/)
  assert.match(source, /addWorkspace/)
  assert.match(source, /pickDirectory/)
  assert.match(source, /archiveAllWorkspace/)
  assert.match(source, /--dsh-content-font-size-secondary/)
  assert.match(source, /--dsh-content-font-delta/)
  assert.match(source, /useMemo/)
  assert.match(source, /--dsw-alias-bg-layer-2/)
  assert.match(source, /sidebar-groups\.relay\.header\.action/)
  assert.match(source, /slots\/changed/)
  assert.match(source, /entriesOfSlot/)
  assert.match(source, /contextMenus/)
  assert.match(source, /resolveContextMenu/)
  assert.match(source, /extraMenuViews/)
  assert.match(source, /renderSlot\(RELAY_SLOT\.headerAction/)
  assert.match(source, /renderSlot\(RELAY_SLOT\.directoryFlow/)
  assert.match(source, /renderSlot\(RELAY_SLOT\.rowLeading/)
  assert.match(source, /renderSlot\(RELAY_SLOT\.rowTrailing/)
  assert.doesNotMatch(source, /--dsw-alias-bg-overlay/)
  assert.doesNotMatch(source, /from '@deepseek-ai\//)
  assert.match(source, /require\('react-dom'\)/)
  assert.match(source, /createPortal/)
  assert.doesNotMatch(source, /dsh-client-ui-primitives/)
  for (const token of ['--dsw-alias-label-primary', '--dsw-alias-border-l2', '--dsw-radius-sm', '--dsw-alias-bg-layer-2']) {
    assert.ok(source.includes(token), `missing theme token ${token}`)
  }
  const css = [...source.matchAll(/'([^']*)'/g)].map((match) => match[1]).filter((text) => text.includes('var(--dsw-') || text.includes(': '))
  for (const line of css) {
    assert.doesNotMatch(line, /#[0-9a-f]{3,8}\b|\brgba?\(/i, `literal color in CSS: ${line}`)
  }
})
