/** Relay slots: mirror the official sidebar extension slots into slots we declare. */

/** Relay slot keys owned by our sidebar.workspaces entry. */
export const RELAY_SLOT = {
  headerAction: 'sidebar-groups.relay.header.action',
  directoryFlow: 'sidebar-groups.relay.directoryFlow',
  rowAction: 'sidebar-groups.relay.session.row.action',
  rowLeading: 'sidebar-groups.relay.session.row.leading',
  rowTrailing: 'sidebar-groups.relay.session.row.trailing',
  rowHover: 'sidebar-groups.relay.session.row.hover',
};

/** Child declarations for the relay slots; registered with our sidebar.workspaces entry. */
export const RELAY_DECLARATIONS = {
  [RELAY_SLOT.headerAction]: { kind: 'list', scope: 'root' },
  [RELAY_SLOT.directoryFlow]: { kind: 'single', scope: 'root' },
  [RELAY_SLOT.rowAction]: { kind: 'list', scope: 'root' },
  [RELAY_SLOT.rowLeading]: { kind: 'list', scope: 'root', inline: true },
  [RELAY_SLOT.rowTrailing]: { kind: 'list', scope: 'root', inline: true },
  [RELAY_SLOT.rowHover]: { kind: 'list', scope: 'root' },
};

/** Official extension slots whose current winners we surface in our own tree. */
export const RELAY_SOURCES = [
  { source: 'sidebar.workspaces.header.action', relay: RELAY_SLOT.headerAction, kind: 'list' },
  { source: 'sidebar.workspaces.directoryFlow', relay: RELAY_SLOT.directoryFlow, kind: 'single' },
  { source: 'sidebar.workspaces.session.row.action', relay: RELAY_SLOT.rowAction, kind: 'list' },
  { source: 'sidebar.session.row.leading', relay: RELAY_SLOT.rowLeading, kind: 'list' },
  { source: 'sidebar.session.row.trailing', relay: RELAY_SLOT.rowTrailing, kind: 'list' },
  { source: 'sidebar.session.row.hover', relay: RELAY_SLOT.rowHover, kind: 'list' },
];

/**
 * Build the relay registration for one official slot winner. Entries that declare
 * child slots or store seats stay out: their declarations and lifecycle belong to
 * their own entry and cannot be reproduced safely under ours.
 * @param {string} kind - source slot kind (`list` or `single`).
 * @param {string} relayKey - our declared relay slot.
 * @param {object} entry - a StoredEntry from the official slot.
 * @returns {object | null} register options, or null when the entry cannot be mirrored.
 */
export function relayRegistration(kind, relayKey, entry) {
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
 * @param {object} ctx - our browser plugin context.
 * @param {{ source: string, relay: string, kind: string }} spec - source slot, relay slot and kind.
 * @returns {() => void} disposer removing the mirrors and the change listener.
 */
export function installSlotRelay(ctx, spec) {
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
 * Install the relays for every official sidebar slot we surface.
 * @param {object} ctx - our browser plugin context.
 * @returns {() => void} disposer removing every relay and listener.
 */
export function installSlotRelays(ctx) {
  if (ctx === null || typeof ctx !== 'object' || ctx.slots === null || typeof ctx.slots !== 'object') return () => {};
  if (typeof ctx.slots.register !== 'function' || typeof ctx.slots.entriesOfSlot !== 'function') return () => {};
  const stops = RELAY_SOURCES.map((spec) => installSlotRelay(ctx, spec));
  return () => { for (const stop of stops.reverse()) { try { stop(); } catch { /* already withdrawn */ } } };
}
