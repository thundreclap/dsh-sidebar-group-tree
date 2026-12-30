/** Browser-half tests: group document helpers/store, relay mirrors, and built bundle shape. */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import * as core from '../src/client/groups-core.js'
import { nextCustomGroupCollapse, planCustomGroups, sessionGroupKey } from '../src/client/group-tree-core.js'
import { createGroupStore } from '../src/client/groups.js'
import * as relay from '../src/client/relay.js'

const source = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')

/** Flush queued microtasks and immediate callbacks. */
const tick = () => new Promise((resolve) => setImmediate(resolve))

test('normalizeDocument keeps valid groups and assignments and drops broken entries', () => {
  const doc = core.normalizeDocument({
    version: 9,
    revision: 12,
    groups: [
      { id: 'g-1', workspaceId: 'ws-1', name: '  复习  ', order: 2 },
      { id: 'g-2', workspaceId: 'ws-1', name: 'x'.repeat(120), order: 3 },
      { id: 'g-3', workspaceId: 'ws-1', name: '   ' },
      { id: 'g-4', workspaceId: '', name: 'bad' },
      { id: 'g-1', workspaceId: 'ws-2', name: 'duplicate id' },
      null,
    ],
    assignments: { 's-1': 'g-1', 's-2': 'g-missing', 's-3': 42 },
    preferences: { showArchived: true, extra: 'x' },
  })
  assert.equal(doc.version, 1)
  assert.equal(doc.revision, 0)
  assert.deepEqual(doc.groups.map((group) => group.id), ['g-1', 'g-2'])
  assert.equal(doc.groups[0].name, '复习')
  assert.equal(doc.groups[0].order, 2)
  assert.equal(doc.groups[1].name.length, 80)
  assert.deepEqual(doc.assignments, { 's-1': 'g-1' })
  assert.deepEqual(doc.preferences, { showArchived: true })
  assert.deepEqual(core.normalizeDocument(null), core.emptyDocument())
})

test('group mutations validate names per Workspace and keep assignments consistent', () => {
  let doc = core.emptyDocument()
  doc = core.withAddedGroup(doc, 'ws-1', ' 复习 ')
  assert.equal(doc.groups[0].name, '复习')
  assert.equal(doc.groups[0].workspaceId, 'ws-1')
  assert.equal(core.withAddedGroup(doc, 'ws-1', '复习'), undefined)
  assert.equal(core.withAddedGroup(doc, 'ws-2', '复习').groups.length, 2)
  assert.equal(core.withAddedGroup(doc, 'ws-1', ''), undefined)
  assert.equal(core.withAddedGroup(doc, 'ws-1', 'x'.repeat(81)), undefined)
  assert.equal(core.groupNameProblem(doc, 'ws-1', '  '), 'empty')
  assert.equal(core.groupNameProblem(doc, 'ws-1', 'x'.repeat(81)), 'tooLong')
  assert.equal(core.groupNameProblem(doc, 'ws-1', '复习'), 'duplicate')
  assert.equal(core.groupNameProblem(doc, 'ws-1', '复习', doc.groups[0].id), null)
  const id = doc.groups[0].id
  const renamed = core.withRenamedGroup(doc, id, '复习二')
  assert.equal(renamed.groups[0].name, '复习二')
  assert.equal(core.withRenamedGroup(doc, id, ' '), undefined)
  doc = core.withAssignment(doc, 'session-a', id)
  assert.deepEqual(doc.assignments, { 'session-a': id })
  assert.deepEqual(core.withAssignment(doc, 'session-a', 'nope').assignments, {})
  assert.equal(core.groupsForWorkspace(doc, 'ws-1').length, 1)
  assert.equal(core.groupsForWorkspace(doc, 'ws-2').length, 0)
  assert.equal(core.groupIdForSession(doc, 'session-a', 'ws-1'), id)
  assert.equal(core.groupIdForSession(doc, 'session-a', 'ws-2'), undefined)
  const cleaned = core.withoutGroup(doc, id)
  assert.deepEqual(cleaned.groups, [])
  assert.deepEqual(cleaned.assignments, {})
})

test('planCustomGroups hides groups under a collapsed Workspace and counts all visible sessions', () => {
  const state = {
    doc: {
      groups: [
        { id: 'g1', workspaceId: 'ws-1', name: 'A', order: 1 },
        { id: 'g2', workspaceId: 'ws-2', name: 'B', order: 2 },
      ],
      assignments: { s1: 'g1', s2: 'g1', s3: 'g2' },
      preferences: {},
    },
  }
  const visible = [{ id: 's1' }, { id: 's2' }, { id: 's4' }]
  const all = [{ id: 's1' }, { id: 's2' }, { id: 's4' }, { id: 's5' }]
  const plan = planCustomGroups(state, 'ws-1', visible, all, {}, true)
  assert.ok(plan)
  assert.equal(plan.groups.length, 1)
  assert.deepEqual(plan.groups[0].rows.map((node) => node.id), ['s1', 's2'])
  assert.equal(plan.groups[0].count, 2, 'counts all visible sessions, not only rendered rows')
  assert.deepEqual(plan.unassigned.map((node) => node.id), ['s4'])
  assert.equal(plan.unassignedCount, 2)
  assert.equal(planCustomGroups(state, 'ws-1', visible, all, {}, false), null, 'a collapsed Workspace shows no custom group rows')
  assert.equal(planCustomGroups(state, 'ws-3', visible, all, {}, true), null, 'a Workspace without groups keeps official rows')
  const collapsed = planCustomGroups(state, 'ws-1', visible, all, { g1: true, '__ungrouped__:ws-1': true }, true)
  assert.equal(collapsed.groups[0].collapsed, true)
  assert.equal(collapsed.ungroupedCollapsed, true)
  assert.equal(sessionGroupKey(state, 'ws-1', 's1'), 'g1')
  assert.equal(sessionGroupKey(state, 'ws-1', 's3'), '', 'another Workspace group never applies here')
})

test('nextCustomGroupCollapse respects a user collapse and still expands reveal targets', () => {
  assert.deepEqual(nextCustomGroupCollapse({}, 'g1', undefined), { g1: false })
  const collapsed = { g1: true }
  const kept = nextCustomGroupCollapse(collapsed, 'g1', undefined)
  assert.equal(kept, collapsed, 'a selected Session does not fight the user collapse')
  assert.equal(kept.g1, true)
  assert.deepEqual(nextCustomGroupCollapse(collapsed, 'g1', 'g1'), { g1: false }, 'a reveal request forces the group open')
  assert.deepEqual(nextCustomGroupCollapse({ g1: false }, 'g2', undefined), { g1: false, g2: false })
  assert.deepEqual(nextCustomGroupCollapse({ g1: true }, 'g2', undefined), { g1: true, g2: false })
})

test('group store loads the Host document and persists whole-document mutations', async () => {
  const calls = []
  let remote = {
    version: 1, revision: 4,
    groups: [{ id: 'g-a', workspaceId: 'ws-1', name: 'A', order: 1 }],
    assignments: { 's-1': 'g-a' },
    preferences: {},
  }
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, init })
    if ((init.method ?? 'GET') === 'GET') return new Response(JSON.stringify({ ok: true, doc: remote }), { status: 200 })
    const body = JSON.parse(init.body)
    remote = { ...remote, revision: remote.revision + 1, groups: body.groups, assignments: body.assignments, preferences: body.preferences }
    return new Response(JSON.stringify({ ok: true, doc: remote, warnings: [] }), { status: 200 })
  }
  const translate = (key, values) => (values === undefined ? key : `${key}:${JSON.stringify(values)}`)
  const store = createGroupStore({ translate, fetchImpl })
  let changes = 0
  const unsubscribe = store.subscribe(() => { changes += 1 })
  await store.load()
  assert.equal(store.getSnapshot().loading, false)
  assert.equal(store.getSnapshot().doc.groups.length, 1)
  assert.equal(store.getSnapshot().error, '')
  assert.equal(calls[0].url, 'api/sidebar-groups')
  assert.equal(calls[0].init.method, 'GET')

  const added = store.addGroup('ws-1', 'B')
  assert.deepEqual(added, { ok: true })
  assert.equal(store.getSnapshot().doc.groups.length, 2, 'optimistic document update')
  const idB = store.getSnapshot().doc.groups[1].id
  await tick()
  const post = calls.find((call) => call.init.method === 'POST')
  assert.equal(post.url, 'api/sidebar-groups')
  const body = JSON.parse(post.init.body)
  assert.equal(body.groups.length, 2)
  assert.equal(store.getSnapshot().doc.groups.length, 2)

  const duplicate = store.addGroup('ws-1', 'B')
  assert.equal(duplicate.ok, false)
  assert.equal(duplicate.error, 'nameTaken')
  assert.equal(store.addGroup('ws-1', ' ').error, 'nameInvalid')

  assert.equal(store.renameGroup(idB, 'C').ok, true)
  await tick()
  assert.equal(store.getSnapshot().doc.groups.find((group) => group.id === idB).name, 'C')
  assert.equal(store.renameGroup(idB, 'A').error, 'nameTaken')

  store.assign('s-2', idB)
  await tick()
  assert.equal(store.getSnapshot().doc.assignments['s-2'], idB)
  store.assign('s-1', '')
  await tick()
  assert.equal(store.getSnapshot().doc.assignments['s-1'], undefined)

  store.openCreateGroup('ws-1')
  assert.deepEqual(store.getSnapshot().ui, { kind: 'create', workspaceId: 'ws-1' })
  store.openRenameGroup(idB)
  assert.equal(store.getSnapshot().ui.kind, 'rename')
  store.openDeleteGroup(idB)
  assert.equal(store.getSnapshot().ui.kind, 'delete')
  store.closeGroupDialog()
  assert.equal(store.getSnapshot().ui, null)

  store.removeGroup('g-a')
  await tick()
  assert.deepEqual(store.getSnapshot().doc.groups.map((group) => group.name), ['C'])
  assert.equal(store.getSnapshot().doc.assignments['s-2'], idB)
  assert.ok(changes > 5)
  unsubscribe()
})

test('group store reports a failed load and a failed save without corrupting state', async () => {
  let getCount = 0
  let failPost = true
  const remote = {
    version: 1, revision: 1,
    groups: [{ id: 'g-a', workspaceId: 'ws-1', name: 'A', order: 1 }],
    assignments: {}, preferences: {},
  }
  const fetchImpl = async (url, init = {}) => {
    if (init.method === 'POST') {
      if (failPost) return new Response(JSON.stringify({ ok: false, error: { message: 'disk full' } }), { status: 500 })
      return new Response(JSON.stringify({ ok: true, doc: remote, warnings: [] }), { status: 200 })
    }
    getCount += 1
    if (getCount === 1) return new Response('{}', { status: 503 })
    return new Response(JSON.stringify({ ok: true, doc: remote }), { status: 200 })
  }
  const translate = (key, values) => (values === undefined ? key : `${key}:${JSON.stringify(values)}`)
  const store = createGroupStore({ translate, fetchImpl })
  await store.load()
  assert.match(store.getSnapshot().error, /^loadFailed/)
  await store.load()
  assert.equal(store.getSnapshot().error, '')
  store.addGroup('ws-1', 'B')
  await tick()
  assert.match(store.getSnapshot().error, /^actionFailed/)
  failPost = false
  await tick()
  assert.equal(store.getSnapshot().doc.groups.length, 1, 'reload restored the Host document')
})

test('relay declarations cover all six official sidebar extension slots', () => {
  assert.deepEqual(Object.keys(relay.RELAY_DECLARATIONS).sort(), [
    'sidebar-groups.relay.directoryFlow',
    'sidebar-groups.relay.header.action',
    'sidebar-groups.relay.session.row.action',
    'sidebar-groups.relay.session.row.hover',
    'sidebar-groups.relay.session.row.leading',
    'sidebar-groups.relay.session.row.trailing',
  ])
  assert.equal(relay.RELAY_DECLARATIONS[relay.RELAY_SLOT.directoryFlow].kind, 'single')
  assert.equal(relay.RELAY_DECLARATIONS[relay.RELAY_SLOT.rowHover].kind, 'list')
  assert.equal(relay.RELAY_DECLARATIONS[relay.RELAY_SLOT.rowLeading].inline, true)
  assert.equal(relay.RELAY_DECLARATIONS[relay.RELAY_SLOT.rowTrailing].inline, true)
  assert.deepEqual(relay.RELAY_SOURCES.map((spec) => spec.source).sort(), [
    'sidebar.session.row.hover',
    'sidebar.session.row.leading',
    'sidebar.session.row.trailing',
    'sidebar.workspaces.directoryFlow',
    'sidebar.workspaces.header.action',
    'sidebar.workspaces.session.row.action',
  ])
})

test('relay mirrors official slot winners, refreshes on slots/changed, and withdraws stale mirrors', () => {
  const registrations = []
  const source = {}
  const listeners = []
  const Header = function Header() {}
  const Flow = function Flow() {}
  const Leading = function Leading() {}
  const Skipped = function Skipped() {}
  const Trailing = function Trailing() {}
  const headerInject = () => ({ face: true })
  source['sidebar.workspaces.header.action'] = [
    { component: Header, options: { id: 'exec-host.add', order: 25 }, locale: 'exec-host', inject: headerInject },
  ]
  source['sidebar.workspaces.directoryFlow'] = [{ component: Flow, options: {} }]
  source['sidebar.workspaces.session.row.action'] = [{ component: Header, options: { id: 'archive', order: 100 } }]
  source['sidebar.session.row.leading'] = [
    { component: Leading, options: { id: 'schedule-mark', order: 10 }, locale: 'schedule' },
    { component: Skipped, options: { id: 'with-children' }, children: { 'child.slot': { kind: 'list', scope: 'root' } } },
    { component: Skipped, options: { id: 'with-store' }, store: {} },
  ]
  const ctx = {
    effect: (callback) => { callback(); return () => {} },
    on: (name, listener) => { if (name === 'slots/changed') listeners.push(listener); return () => {} },
    slots: {
      register: (registration, component) => {
        const record = { registration, component, disposed: false }
        registrations.push(record)
        return () => { record.disposed = true }
      },
      entriesOfSlot: (name) => source[name] ?? [],
    },
  }
  const stop = relay.installSlotRelays(ctx)
  const mirrors = (name) => registrations.filter((record) => record.registration.name === name)
  assert.equal(mirrors('sidebar-groups.relay.header.action').length, 1)
  assert.equal(mirrors('sidebar-groups.relay.header.action')[0].registration.id, 'exec-host.add')
  assert.equal(mirrors('sidebar-groups.relay.header.action')[0].registration.inject, headerInject)
  assert.equal(mirrors('sidebar-groups.relay.directoryFlow').length, 1)
  assert.equal(mirrors('sidebar-groups.relay.session.row.action').length, 1)
  assert.equal(mirrors('sidebar-groups.relay.session.row.leading').length, 1, 'children/store entries stay out')
  assert.equal(mirrors('sidebar-groups.relay.session.row.trailing').length, 0)
  assert.equal(mirrors('sidebar-groups.relay.session.row.hover').length, 0)

  source['sidebar.session.row.leading'] = []
  source['sidebar.session.row.trailing'] = [{ component: Trailing, options: { id: 'forge-panel.row', order: 10 }, locale: 'forge-panel' }]
  for (const listener of listeners) {
    listener('sidebar.session.row.leading')
    listener('sidebar.session.row.trailing')
  }
  assert.equal(mirrors('sidebar-groups.relay.session.row.leading')[0].disposed, true)
  assert.equal(mirrors('sidebar-groups.relay.session.row.trailing').length, 1)
  stop()
  assert.ok(mirrors('sidebar-groups.relay.session.row.trailing')[0].disposed)
})

test('relayRegistration copies the official registration shape and refuses unsafe entries', () => {
  const component = () => null
  const inject = () => ({})
  const list = relay.relayRegistration('list', 'relay.slot', { component, options: { id: 'mark', order: 10 }, locale: 'schedule', inject })
  assert.equal(list.name, 'relay.slot')
  assert.equal(list.id, 'mark')
  assert.equal(list.order, 10)
  assert.equal(list.locale, 'schedule')
  assert.equal(list.inject, inject)
  assert.equal(relay.relayRegistration('single', 'relay.slot', { component, options: {} }).name, 'relay.slot')
  assert.equal(relay.relayRegistration('list', 'relay.slot', { component, options: {} }), null)
  assert.equal(relay.relayRegistration('single', 'relay.slot', { component, options: {}, children: {} }), null)
  assert.equal(relay.relayRegistration('single', 'relay.slot', { component, options: {}, store: {} }), null)
  assert.equal(relay.relayRegistration('single', 'relay.slot', { options: {} }), null)
})

test('built bundle keeps the official sidebar feature set behind our relay and group layer', () => {
  assert.match(source, /Generated by scripts\/build-client\.mjs/)
  assert.match(source, /window\.__ModuleLoader__\.load\(/)
  assert.match(source, /id: 'dsh-sidebar-groups'/)
  assert.match(source, /factory: \(require\) =>/)
  assert.doesNotMatch(source, /__SBG_CSS_PLACEHOLDER__/)
  for (const marker of [
    'sidebar-groups.relay.session.row.hover',
    'sidebar-groups.relay.session.row.action',
    'sidebar-groups.relay.directoryFlow',
    'SessionHoverContent',
    'SearchResults',
    'FlatList',
    'deriveGroups',
    'contextMenus.register',
    'sidebar-groups.assign',
    'sidebar-groups.delete-session',
    'createGroupStore',
  ]) assert.ok(source.includes(marker), `missing bundle marker ${marker}`)
  for (const shared of ['react', 'react/jsx-runtime', '@deepseek-ai/dsh-client-ui-primitives/client', '@deepseek-ai/dsh-client-store']) {
    assert.ok(source.includes(`require("${shared}")`), `missing shared require ${shared}`)
  }
  assert.doesNotMatch(source, /sidebar-groups\.reload-groups/, 'the reload-groups header action is removed')
  assert.doesNotMatch(source, /sidebar-groups\.reload-page/, 'the reload-page header action is removed')
  assert.doesNotMatch(source, /require\("@deepseek-ai\/dsh-client-ui-workspace"/)
})

test('built bundle factory evaluates with the page module loader and shared-module stubs', () => {
  let definition
  const window = { __ModuleLoader__: { load: (value) => { definition = value } } }
  runInNewContext(source, { window, console, document: undefined, fetch: async () => new Response('{}') })
  assert.equal(definition.id, 'dsh-sidebar-groups')
  const anyFunction = new Proxy(function placeholder() {}, {
    get: () => anyFunction,
    apply: () => ({ getSnapshot: () => undefined, subscribe: () => () => {} }),
  })
  const exports = definition.factory((id) => {
    if (id === 'react' || id === 'react/jsx-runtime' || id === '@deepseek-ai/dsh-client-ui-primitives/client') return anyFunction
    if (id === '@deepseek-ai/dsh-client-store') {
      return {
        defineStore: () => ({ create: () => ({ getSnapshot: () => ({}), subscribe: () => () => {}, actions: {} }) }),
        createSnapshotStore: (initial) => { let value = initial; const listeners = new Set(); return { getSnapshot: () => value, subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn) }, set: (next) => { value = next; for (const fn of listeners) fn() } } },
      }
    }
    throw new Error(`unexpected module ${id}`)
  })
  assert.equal(typeof exports.apply, 'function')
  assert.deepEqual([...exports.inject].sort(), ['contextMenus', 'locale', 'slots'])
  assert.equal(typeof exports.__testing.groupsForWorkspace, 'function')
  assert.equal(typeof exports.__testing.relayRegistration, 'function')
})
