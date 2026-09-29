// store.js — crash-safe persistence in localStorage.
//
// Every change is written immediately (localStorage writes are synchronous,
// so nothing is lost if the tab is killed a moment later). Before each write,
// the previous good copy is kept under a backup key; if the main copy is ever
// unreadable, the app loads the backup instead of starting blank.

import { DEFAULT_QUICK, PALETTE, normQuick } from './game.js';

export const SCHEMA = 1;
export const KEY = 'tally:state';
export const BACKUP_KEY = 'tally:state:backup';

export function defaults() {
  return {
    v: SCHEMA,
    settings: { theme: 'system', size: 'm', wakeLock: true, installHintDismissed: false },
    game: null,
    history: [],
    ui: { screen: 'setup', prev: null, sel: null, fresh: true, neg: false, minus: false, historyId: null, setup: null },
  };
}

function validTeam(t) {
  return t && typeof t.id === 'string' && typeof t.name === 'string';
}

/** Repairs a game object in place; returns false if it is beyond repair. */
function fixGame(g) {
  if (!g || typeof g !== 'object') return false;
  if (!Array.isArray(g.teams) || !g.teams.length || !g.teams.every(validTeam)) return false;
  if (!Array.isArray(g.rounds)) return false;
  g.rounds = g.rounds.filter((r) => r && typeof r.id === 'string' && r.scores && typeof r.scores === 'object');
  if (!g.rounds.length) g.rounds.push({ id: 'r' + Date.now().toString(36), scores: {} });
  g.teams.forEach((t, i) => { if (typeof t.color !== 'string') t.color = PALETTE[i % PALETTE.length]; });
  if (typeof g.id !== 'string') g.id = 'g' + Date.now().toString(36);
  if (typeof g.name !== 'string') g.name = '';
  if (g.status !== 'finished') g.status = 'active';
  if (g.winMode !== 'low') g.winMode = 'high';
  if (!(typeof g.target === 'number' && g.target > 0)) g.target = null;
  g.quick = normQuick(g.quick || DEFAULT_QUICK);
  if (!g.dealer || typeof g.dealer !== 'object') g.dealer = { enabled: false, startId: g.teams[0].id };
  g.createdAt = Number(g.createdAt) || Date.now();
  g.updatedAt = Number(g.updatedAt) || g.createdAt;
  return true;
}

export function sanitize(o) {
  if (!o || typeof o !== 'object' || typeof o.v !== 'number') return null;
  const d = defaults();
  const s = {
    v: SCHEMA,
    settings: { ...d.settings, ...(o.settings || {}) },
    ui: { ...d.ui, ...(o.ui || {}) },
    game: o.game && fixGame(o.game) ? o.game : null,
    history: Array.isArray(o.history) ? o.history.filter(fixGame) : [],
  };
  return s;
}

export function parse(raw) {
  if (!raw) return null;
  try {
    return sanitize(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** Returns { state, from: 'main' | 'backup' | null } */
export function load() {
  let main = null;
  let backup = null;
  try { main = parse(localStorage.getItem(KEY)); } catch { /* storage blocked */ }
  if (main) return { state: main, from: 'main' };
  try { backup = parse(localStorage.getItem(BACKUP_KEY)); } catch { /* storage blocked */ }
  if (backup) return { state: backup, from: 'backup' };
  return { state: defaults(), from: null };
}

let lastWritten = null;

export function save(state) {
  let json;
  try {
    json = JSON.stringify(state);
  } catch (e) {
    console.error('Serialise failed', e);
    return false;
  }
  if (json === lastWritten) return true;
  try {
    const prev = localStorage.getItem(KEY);
    if (prev && prev !== json && parse(prev)) {
      try { localStorage.setItem(BACKUP_KEY, prev); } catch { /* backup is best-effort */ }
    }
    localStorage.setItem(KEY, json);
    lastWritten = json;
    return true;
  } catch (e) {
    console.error('Save failed', e);
    return false;
  }
}

/** Ask the browser not to evict our data. Resolves to true/false/null (unsupported). */
export async function requestPersist() {
  try {
    if (!navigator.storage || !navigator.storage.persist) return null;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function isPersisted() {
  try {
    if (!navigator.storage || !navigator.storage.persisted) return null;
    return await navigator.storage.persisted();
  } catch {
    return null;
  }
}
