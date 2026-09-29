// app.js — UI for Tally. Plain ES modules, no build step.
import * as G from './game.js';
import * as S from './store.js';

const VERSION = '1.0.0';
// Set by the single-file build when Tally runs as an embedded page (no service worker, install or share).
const EMBEDDED = !!window.TALLY_EMBEDDED;

const loaded = S.load();
let state = loaded.state;
let wakeLock = null;
let wakePending = false;
let installPrompt = null;
let toastTimer = null;

/* =========================================================================
   Helpers
   ========================================================================= */

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

const ICONS = {
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  back: '<path d="M15 18l-6-6 6-6"/>',
  history: '<path d="M3 12a9 9 0 1 0 2.64-6.36L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  flag: '<path d="M5 22V4"/><path d="M5 4h12l-2.5 4.5L17 13H5"/>',
  trophy: '<path d="M8 21h8M12 17v4"/><path d="M7 4h10v6a5 5 0 0 1-10 0z"/><path d="M7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3"/>',
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  reset: '<path d="M1 4v6h6"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  play: '<path d="M7 4l13 8-13 8z"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/>',
  grip: '<path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" stroke-width="3"/>',
  up: '<path d="M18 15l-6-6-6 6"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  share: '<path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M16 6l-4-4-4 4M12 2v13"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  backspace: '<path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z"/><path d="M18 9l-6 6M12 9l6 6"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  eraser: '<path d="M20 20H7L3 16l10-10 7 7-3.5 3.5"/><path d="M6 11l7 7"/>',
  insert: '<path d="M3 17h18M3 21h18M12 3v10M7 8h10"/>',
};
const icon = (name) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;
const iconBtn = (name, label, act, extra = '') =>
  `<button type="button" class="icon-btn" data-act="${act}" aria-label="${esc(label)}" title="${esc(label)}" ${extra}>${icon(name)}</button>`;

function toast(msg, kind = '') {
  const t = $('#toast');
  t.textContent = msg;
  t.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = 'toast'; }, kind === 'error' ? 5000 : 2400);
}

function save() {
  const ok = S.save(state);
  if (!ok) toast('Couldn’t save — browser storage is full or blocked.', 'error');
  return ok;
}

/** Save then redraw. Every user change goes through here. */
function commit() {
  if (state.game) state.game.updatedAt = Date.now();
  save();
  render();
}

function nextColor(used) {
  return G.PALETTE.find((c) => !used.includes(c)) || G.PALETTE[used.length % G.PALETTE.length];
}

function gameById(id) {
  if (state.game && state.game.id === id) return state.game;
  return state.history.find((h) => h.id === id) || null;
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}

function installInfo() {
  if (EMBEDDED) return { standalone: true, ios: false, canPrompt: false };
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return { standalone, ios, canPrompt: !!installPrompt };
}

/* =========================================================================
   Modal dialogs (bottom sheets on phones)
   ========================================================================= */

function modal({ title, body = '', actions = [], vertical = false, onOpen, onClose }) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'modal';
    d.innerHTML = `<form class="modal-inner" novalidate>
      <header class="modal-head"><h2></h2>${iconBtn('x', 'Close', '', 'data-close')}</header>
      <div class="modal-body"></div>
      <footer class="modal-actions${vertical ? ' vertical' : ''}"></footer>
    </form>`;
    d.querySelector('h2').textContent = title;
    const form = d.querySelector('form');
    const bodyEl = d.querySelector('.modal-body');
    const foot = d.querySelector('.modal-actions');
    let primary = null;
    let done = false;

    // Resolve synchronously so the chosen action runs before the next tap.
    const finish = (result) => {
      if (done) return;
      done = true;
      if (d.open) d.close();
      d.remove();
      if (onClose) onClose();
      resolve(result);
    };
    const close = (value) => {
      finish(value === undefined || value === null ? null : { value, form: Object.fromEntries(new FormData(form)) });
    };

    if (typeof body === 'function') body(bodyEl, close);
    else bodyEl.innerHTML = body;

    actions.forEach((a) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `btn ${a.cls || ''}`;
      b.textContent = a.label;
      b.addEventListener('click', () => close(a.value));
      foot.append(b);
      if (a.primary) primary = a;
    });

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (primary) close(primary.value);
    });
    d.addEventListener('click', (e) => {
      const v = e.target.closest('[data-value]');
      if (v && d.contains(v)) { close(v.dataset.value); return; }
      if (e.target.closest('[data-close]') || e.target === d) close();
    });
    d.addEventListener('close', () => finish(null)); // Esc key or browser back
    document.body.append(d);
    d.showModal();
    if (onOpen) onOpen(d);
  });
}

async function confirmDlg(title, text, okLabel = 'OK', danger = false) {
  const r = await modal({
    title,
    body: `<p>${esc(text)}</p>`,
    actions: [{ label: 'Cancel' }, { label: okLabel, value: 'ok', cls: danger ? 'btn-danger' : 'btn-primary', primary: true }],
  });
  return !!r && r.value === 'ok';
}

const menuList = (items) => `<div class="menu-list">${items.map((it) => (it === '-' ? '<hr>'
  : `<button type="button" data-value="${it.v}" class="${it.danger ? 'danger' : ''}">${icon(it.icon)}<span>${esc(it.label)}</span></button>`)).join('')}</div>`;

async function pickColor(current) {
  const r = await modal({
    title: 'Pick a color',
    body: `<div class="palette">${G.PALETTE.map((c) => `<button type="button" class="swatch" style="--c:${c}" data-value="${c}" aria-label="Color ${c}" aria-pressed="${c === current}"></button>`).join('')}</div>`,
  });
  return r ? r.value : null;
}

/* =========================================================================
   Screens & routing
   ========================================================================= */

function screen() {
  const ui = state.ui;
  if (ui.screen === 'historyDetail') {
    return state.history.some((h) => h.id === ui.historyId) ? 'historyDetail' : 'history';
  }
  if (ui.screen === 'history') return 'history';
  if (state.game && state.game.status === 'active') return 'game';
  if (ui.screen === 'setup') return 'setup';
  if (state.game && state.game.status === 'finished') return 'results';
  return 'setup';
}

function render() {
  const scr = screen();
  applySettings();
  renderTopbar(scr);
  $('#screen-setup').hidden = scr !== 'setup';
  $('#screen-game').hidden = scr !== 'game';
  $('#screen-results').hidden = scr !== 'results';
  $('#screen-history').hidden = scr !== 'history' && scr !== 'historyDetail';
  document.body.dataset.screen = scr;
  // Empty hidden screens so stale content never lingers.
  ['setup', 'game', 'results', 'history'].forEach((id) => {
    const el = $(`#screen-${id}`);
    if (el.hidden && el.innerHTML) el.innerHTML = '';
  });
  if (scr === 'setup') renderSetup();
  else if (scr === 'game') renderGame();
  else if (scr === 'results') $('#screen-results').innerHTML = resultsHTML(state.game, 'current');
  else if (scr === 'history') renderHistory();
  else if (scr === 'historyDetail') $('#screen-history').innerHTML = resultsHTML(state.history.find((h) => h.id === state.ui.historyId), 'history');
  syncWakeLock();
}

function go(scr) {
  const cur = screen();
  if (scr === 'history' && cur !== 'history' && cur !== 'historyDetail') state.ui.prev = cur;
  state.ui.screen = scr;
  $('#toast').className = 'toast'; // don't carry a message onto another screen
  commit();
  const el = scr === 'history' || scr === 'historyDetail' ? $('#screen-history') : $(`#screen-${scr}`);
  if (el) el.scrollTop = 0;
}

function renderTopbar(scr) {
  const brand = '<div class="title brand"><img src="icons/icon-192.png" alt=""><span>Tally</span></div>';
  let h = '';
  if (scr === 'setup' || scr === 'results') {
    h = brand + iconBtn('history', 'History', 'go-history') + iconBtn('settings', 'Settings', 'settings');
  } else if (scr === 'game') {
    h = `<button type="button" class="title" data-act="game-settings" aria-label="Game settings: ${esc(G.displayName(state.game))}"><span id="gameTitle">${esc(G.displayName(state.game))}</span>${icon('edit')}</button>`
      + `<button type="button" class="btn btn-sm btn-primary" data-act="finish" id="finishBtn">${icon('flag')}Finish</button>`
      + iconBtn('menu', 'Menu', 'menu', 'id="menuBtn"');
  } else if (scr === 'history') {
    h = iconBtn('back', 'Back', 'go-back') + '<div class="title"><span>History</span></div>';
  } else if (scr === 'historyDetail') {
    const e = state.history.find((x) => x.id === state.ui.historyId);
    h = iconBtn('back', 'Back to history', 'go-back') + `<div class="title"><span>${esc(G.displayName(e))}</span></div>`;
  }
  $('#topbar').innerHTML = h;
}

/* =========================================================================
   Setup screen
   ========================================================================= */

function draftFrom(src) {
  if (!src) {
    return { name: '', teams: [{ name: '', color: G.PALETTE[0] }, { name: '', color: G.PALETTE[1] }], winMode: 'high', target: null, quick: G.DEFAULT_QUICK.slice(), dealer: false };
  }
  return {
    name: '',
    teams: src.teams.map((t) => ({ name: t.name, color: t.color })),
    winMode: src.winMode,
    target: src.target,
    quick: src.quick.slice(),
    dealer: !!(src.dealer && src.dealer.enabled),
  };
}

function setupDraft() {
  if (!state.ui.setup || !Array.isArray(state.ui.setup.teams) || !state.ui.setup.teams.length) {
    state.ui.setup = draftFrom(state.game || state.history[0]);
  }
  return state.ui.setup;
}

function installBannerHTML() {
  if (state.settings.installHintDismissed) return '';
  const i = installInfo();
  if (i.standalone) return '';
  if (i.ios) {
    return `<div class="banner" id="installBanner">${icon('download')}<div style="flex:1"><p><strong>Install Tally first.</strong> Tap Safari’s Share button, then “Add to Home Screen”. Games saved in Safari don’t carry over to the installed app.</p>
      <div class="actions"><button type="button" class="btn btn-sm" data-act="install-dismiss">Got it</button></div></div></div>`;
  }
  if (i.canPrompt) {
    return `<div class="banner" id="installBanner">${icon('download')}<div style="flex:1"><p><strong>Install Tally</strong> to use it offline with safer storage.</p>
      <div class="actions"><button type="button" class="btn btn-sm btn-primary" data-act="install">Install</button><button type="button" class="btn btn-sm" data-act="install-dismiss">Not now</button></div></div></div>`;
  }
  return '';
}

function renderSetup() {
  const d = setupDraft();
  const n = d.teams.length;
  const hasNames = d.teams.some((t) => t.name.trim());
  $('#screen-setup').innerHTML = `<div class="page">
    ${installBannerHTML()}
    <div class="card stack">
      <label class="field"><span>Game name <em>(optional)</em></span>
        <input class="input" id="su-name" data-su="name" maxlength="60" placeholder="e.g. Friday night Hearts" value="${esc(d.name)}" autocomplete="off" enterkeyhint="next"></label>
    </div>
    <div class="card">
      <div class="row between">
        <h2>How many teams?</h2>
        <div class="stepper">
          <button type="button" data-act="su-count" data-d="-1" aria-label="Fewer teams" ${n <= 1 ? 'disabled' : ''}>−</button>
          <output id="su-count" aria-live="polite">${n}</output>
          <button type="button" data-act="su-count" data-d="1" aria-label="More teams" ${n >= G.MAX_TEAMS ? 'disabled' : ''}>+</button>
        </div>
      </div>
      <ol class="team-inputs">${d.teams.map((t, i) => `<li>
        <span class="num">${i + 1}</span>
        <button type="button" class="swatch" style="--c:${t.color}" data-act="su-color" data-i="${i}" aria-label="Color for team ${i + 1}"></button>
        <input class="input" data-su="team" data-i="${i}" placeholder="Team ${i + 1}" value="${esc(t.name)}" maxlength="40" autocomplete="off" enterkeyhint="${i === n - 1 ? 'done' : 'next'}" aria-label="Team ${i + 1} name">
      </li>`).join('')}</ol>
      ${hasNames ? '<div class="row" style="justify-content:flex-end;margin-top:.5rem"><button type="button" class="btn btn-ghost btn-sm" data-act="su-clear">Clear names</button></div>' : ''}
    </div>
    <div class="card stack">
      <h2>Rules</h2>
      <div class="field"><span>Winner</span>
        <div class="seg" role="group" aria-label="Winner">
          <button type="button" data-act="su-win" data-v="high" aria-pressed="${d.winMode !== 'low'}">Highest score</button>
          <button type="button" data-act="su-win" data-v="low" aria-pressed="${d.winMode === 'low'}">Lowest score</button>
        </div></div>
      <label class="field"><span>Target score <em>(optional)</em></span>
        <input class="input" type="number" inputmode="numeric" min="1" data-su="target" placeholder="No target" value="${d.target ?? ''}">
        <small>When a team reaches it, Tally asks if this is the final round.</small></label>
      <div class="field"><span>Quick-add buttons</span>
        <div class="quick-inputs">${d.quick.map((q, i) => `<input class="input" type="number" inputmode="numeric" min="1" data-su="quick" data-i="${i}" value="${q ?? ''}" aria-label="Quick button ${i + 1}">`).join('')}</div></div>
      <label class="switch"><input type="checkbox" data-su="dealer" ${d.dealer ? 'checked' : ''}>
        <span>Show dealer / first player<br><small class="muted">Moves to the next team each round</small></span></label>
    </div>
    <div class="start-bar"><button type="button" class="btn btn-primary btn-lg btn-block" data-act="start" id="startBtn">${icon('play')}Start game</button></div>
  </div>`;
}

function onSetupInput(e) {
  const el = e.target;
  const k = el.dataset.su;
  if (!k) return;
  const d = setupDraft();
  const i = Number(el.dataset.i);
  if (k === 'name') d.name = el.value;
  else if (k === 'team') d.teams[i].name = el.value;
  else if (k === 'target') d.target = G.toInt(el.value);
  else if (k === 'quick') d.quick[i] = G.toInt(el.value);
  else if (k === 'dealer') d.dealer = el.checked;
  save();
}

function startGame() {
  const d = setupDraft();
  state.game = G.createGame(d);
  state.ui.setup = null;
  state.ui.screen = 'game';
  selectCell(state.game.rounds[0].id, state.game.teams[0].id);
  commit();
  S.requestPersist();
}

/* =========================================================================
   Game screen: grid
   ========================================================================= */

function gridHTML(g, { editable }) {
  const { totals, cum, status } = G.compute(g);
  const ranks = G.rankMap(g, totals);
  const any = G.anyScore(g);
  const sel = editable ? state.ui.sel : null;
  const tag = editable ? 'button' : 'div';
  const typeAttr = editable ? ' type="button"' : '';

  const head = `<tr class="r-hdr"><th class="corner" scope="col">Rnd</th>${g.teams.map((t) => `<th class="team" scope="col" style="--c:${t.color}">
      <${tag}${typeAttr} ${editable ? `data-act="team-edit" data-t="${t.id}" aria-label="Edit team ${esc(t.name)}"` : ''}>${esc(t.name)}</${tag}></th>`).join('')}</tr>`;

  const tot = `<tr class="r-tot"><th class="corner" scope="row">Total</th>${g.teams.map((t) => {
    const lead = any && ranks[t.id] === 1;
    return `<th class="total${lead ? ' lead' : ''}" data-t="${t.id}"><div><span class="tval">${G.fmt(totals[t.id])}</span>${any ? `<span class="rank">${G.ordinal(ranks[t.id])}</span>` : ''}</div></th>`;
  }).join('')}</tr>`;

  const body = g.rounds.map((r, i) => {
    const dealerId = G.dealerFor(g, i);
    const cur = sel && sel.r === r.id;
    const cells = g.teams.map((t) => {
      const v = G.scoreOf(r, t.id);
      const isSel = sel && cur && sel.t === t.id;
      let shown = v === null ? '' : G.fmt(v);
      if (isSel && v === null && state.ui.neg) shown = '−';
      const label = `${t.name}, round ${i + 1}: ${v === null ? 'blank' : G.fmt(v)}`;
      return `<td class="cell${isSel ? ' sel' : ''}${v === null ? ' blank' : ''}" style="--c:${t.color}">
        <${tag}${typeAttr} ${editable ? `data-act="cell" data-r="${r.id}" data-t="${t.id}" aria-label="${esc(label)}"` : ''}>${dealerId === t.id ? '<span class="dealer" title="Dealer / first player">D</span>' : ''}<span class="sc">${shown}</span><span class="cum">${v === null ? '' : G.fmt(cum[i][t.id])}</span></${tag}></td>`;
    }).join('');
    return `<tr data-r="${r.id}"><th class="rnum ${status[i]}${cur ? ' cur' : ''}" scope="row">
      <${tag}${typeAttr} ${editable ? `data-act="round-menu" data-r="${r.id}" aria-label="Round ${i + 1} options"` : ''}><span>${i + 1}</span><i class="st"></i></${tag}></th>${cells}</tr>`;
  }).join('');

  return `<table class="grid" id="${editable ? 'scoreGrid' : ''}"><thead>${head}${tot}</thead><tbody>${body}</tbody></table>`;
}

function validateSel() {
  const g = state.game;
  const s = state.ui.sel;
  if (!s || !g) return;
  if (!g.rounds.some((r) => r.id === s.r) || !g.teams.some((t) => t.id === s.t)) state.ui.sel = null;
}

function selectCell(r, t) {
  state.ui.sel = { r, t };
  state.ui.fresh = true;
  state.ui.neg = false;
  state.ui.minus = false;
}

function scrollToSel() {
  const el = document.querySelector('#scoreGrid .cell.sel');
  if (el) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function targetBannerHTML(g, totals) {
  if (!g.target || g.targetDismissed) return '';
  const hits = G.targetHits(g, totals);
  if (!hits.length) return '';
  return `<div class="banner target-banner" id="targetBanner" role="status">${icon('flag')}<div style="flex:1">
    <p><strong>${hits.length > 2 ? `${hits.length} teams` : hits.map((t) => esc(t.name)).join(' & ')}</strong> reached ${G.fmt(g.target)}. Final round?</p>
    <div class="actions"><button type="button" class="btn btn-sm btn-primary" data-act="finish">Finish game</button>
    <button type="button" class="btn btn-sm" data-act="target-dismiss">Keep playing</button></div></div></div>`;
}

function keypadHTML(g) {
  const sel = state.ui.sel;
  if (!sel) return '<div class="kp-hint" id="kpHint">Tap any cell to enter a score</div>';
  const ri = g.rounds.findIndex((r) => r.id === sel.r);
  const team = g.teams.find((t) => t.id === sel.t);
  const v = G.scoreOf(g.rounds[ri], team.id);
  const total = G.compute(g).totals[team.id];
  const shown = v === null ? (state.ui.neg ? '−' : '—') : G.fmt(v);
  const isLast = ri === g.rounds.length - 1 && team.id === g.teams[g.teams.length - 1].id;
  const minus = state.ui.minus;
  const key = (area, act, label, extra = '', cls = '') =>
    `<button type="button" class="key ${cls}" style="grid-area:${area}" data-act="${act}" ${extra}>${label}</button>`;
  return `<div class="keypad-wrap"><div class="keypad" id="keypad" style="--c:${team.color}">
    <div class="kp-head">
      <span class="kp-dot"></span>
      <div class="kp-who"><div class="kp-team" id="kpTeam">${esc(team.name)}</div><div class="kp-sub">Round ${ri + 1} · Total ${G.fmt(total)}</div></div>
      <output class="kp-val${v === null ? ' blank' : ''}" id="kpVal" aria-live="polite">${shown}</output>
      <button type="button" class="btn btn-sm kp-done" data-act="kp-done">Done</button>
    </div>
    <div class="kp-grid${minus ? ' minus' : ''}">
      ${key('mn', 'kp-minus', '−', `aria-pressed="${minus}" aria-label="Subtract mode" title="Make quick buttons subtract"`, 'mn')}
      ${g.quick.map((q, i) => key(`q${i}`, 'kp-quick', `${minus ? '−' : '+'}${q}`, `data-n="${q}"`, 'q')).join('')}
      ${[7, 8, 9, 4, 5, 6, 1, 2, 3, 0].map((d) => key(`k${d}`, 'kp-digit', d, `data-d="${d}"`)).join('')}
      ${key('bk', 'kp-back', icon('backspace'), 'aria-label="Backspace"', 'fn')}
      ${key('cl', 'kp-clear', 'Clear', '', 'fn')}
      ${key('ng', 'kp-neg', '±', 'aria-label="Make negative or positive"', 'fn')}
      ${key('nx', 'kp-next', `${isLast ? 'Next round' : 'Next'} →`, 'id="kpNext"', 'nx')}
    </div>
  </div></div>`;
}

function renderGame() {
  const g = state.game;
  validateSel();
  const old = $('#gridWrap');
  const pos = old ? [old.scrollTop, old.scrollLeft] : null;
  const { totals } = G.compute(g);
  $('#screen-game').innerHTML = `<div class="grid-wrap" id="gridWrap">${gridHTML(g, { editable: true })}
      <div class="add-round-wrap"><button type="button" class="btn btn-sm add-round" data-act="add-round" id="addRound">${icon('plus')}Add round</button></div>
    </div>
    ${targetBannerHTML(g, totals)}
    ${keypadHTML(g)}`;
  if (pos) {
    const w = $('#gridWrap');
    w.scrollTop = pos[0];
    w.scrollLeft = pos[1];
  }
}

/* =========================================================================
   Game screen: keypad logic
   ========================================================================= */

function selRound() {
  const g = state.game;
  const s = state.ui.sel;
  return s && g ? g.rounds.find((r) => r.id === s.r) : null;
}
const selValue = () => G.scoreOf(selRound(), state.ui.sel.t);
function setSelValue(v) {
  G.setScore(selRound(), state.ui.sel.t, v);
}

function kpDigit(d) {
  if (!selRound()) return;
  let v = state.ui.fresh ? null : selValue();
  let neg = v === null ? state.ui.neg : v < 0;
  let s = v === null ? '' : String(Math.abs(v));
  if (s === '0') s = '';
  if (s.length >= 7) return;
  s += String(d);
  const out = (neg ? -1 : 1) * parseInt(s, 10);
  setSelValue(out);
  state.ui.fresh = false;
  state.ui.neg = out === 0 && neg;
  commit();
}

function kpBack() {
  if (!selRound()) return;
  const v = selValue();
  state.ui.fresh = false;
  if (v === null) {
    state.ui.neg = false;
  } else {
    const s = String(Math.abs(v)).slice(0, -1);
    setSelValue(s ? Math.sign(v) * parseInt(s, 10) : null);
    state.ui.neg = false;
  }
  commit();
}

function kpClear() {
  if (!selRound()) return;
  setSelValue(null);
  state.ui.fresh = true;
  state.ui.neg = false;
  commit();
}

function kpNeg() {
  if (!selRound()) return;
  const v = selValue();
  if (v === null || v === 0) state.ui.neg = !state.ui.neg;
  else setSelValue(-v);
  state.ui.fresh = false;
  commit();
}

function kpQuick(n) {
  if (!selRound()) return;
  const v = selValue() ?? 0;
  setSelValue(v + (state.ui.minus ? -n : n));
  state.ui.fresh = false;
  state.ui.neg = false;
  commit();
}

function kpNext() {
  const g = state.game;
  const s = state.ui.sel;
  if (!s) return;
  const ri = g.rounds.findIndex((r) => r.id === s.r);
  const ti = g.teams.findIndex((t) => t.id === s.t);
  if (ti < g.teams.length - 1) {
    selectCell(s.r, g.teams[ti + 1].id);
  } else if (ri < g.rounds.length - 1) {
    selectCell(g.rounds[ri + 1].id, g.teams[0].id);
  } else if (G.roundEntered(g.rounds[ri], g.teams) > 0) {
    const nr = G.newRound();
    g.rounds.push(nr);
    selectCell(nr.id, g.teams[0].id);
  } else {
    selectCell(s.r, g.teams[0].id);
  }
  commit();
  scrollToSel();
}

function moveSel(dr, dt) {
  const g = state.game;
  const s = state.ui.sel;
  if (!s) return;
  const ri = Math.min(g.rounds.length - 1, Math.max(0, g.rounds.findIndex((r) => r.id === s.r) + dr));
  const ti = Math.min(g.teams.length - 1, Math.max(0, g.teams.findIndex((t) => t.id === s.t) + dt));
  selectCell(g.rounds[ri].id, g.teams[ti].id);
  commit();
  scrollToSel();
}

function selectFirstBlank() {
  const g = state.game;
  const last = g.rounds[g.rounds.length - 1];
  const t = g.teams.find((x) => G.scoreOf(last, x.id) === null) || g.teams[0];
  selectCell(last.id, t.id);
}

/* =========================================================================
   Game flows: finish, new game, reset, rounds, teams, settings
   ========================================================================= */

function markFinished(g) {
  G.trimTrailingEmpty(g);
  g.status = 'finished';
  g.finishedAt = Date.now();
  state.history = state.history.filter((h) => h.id !== g.id);
  state.history.unshift(G.clone(g));
}

async function finishFlow() {
  const g = state.game;
  if (!g || g.status !== 'active') return;
  if (!G.anyScore(g)) { toast('Enter at least one score before finishing'); return; }
  const { status } = G.compute(g);
  let lastIdx = status.length - 1;
  while (lastIdx > 0 && status[lastIdx] === 'empty') lastIdx--;
  const played = G.roundsPlayed(g);
  const note = status[lastIdx] === 'partial'
    ? `Round ${lastIdx + 1} isn’t complete — blank scores count as 0.`
    : `This locks in the final scores after ${plural(played, 'round')}.`;
  const r = await modal({
    title: 'Finish game?',
    body: `<p>${esc(note)}</p>
      <label class="field"><span>Name this game <em>(optional)</em></span>
      <input class="input" name="gname" id="finishName" maxlength="60" autocomplete="off" placeholder="${esc(G.defaultName(g))}" value="${esc(g.name)}"></label>
      <p class="muted small">It’s saved to History so you can look back on it.</p>`,
    actions: [{ label: 'Cancel' }, { label: 'Finish game', value: 'ok', cls: 'btn-primary', primary: true }],
  });
  if (!r || r.value !== 'ok') return;
  g.name = String(r.form.gname || '').trim();
  markFinished(g);
  state.ui.sel = null;
  state.ui.screen = 'results';
  state.ui.setup = null;
  commit();
  $('#screen-results').scrollTop = 0;
}

/** Makes sure no game is in progress. Returns false if the user cancels. */
async function ensureNoActiveGame() {
  const g = state.game;
  if (!g || g.status !== 'active') return 'none';
  if (!G.anyScore(g)) return 'discarded';
  const r = await modal({
    title: 'Game in progress',
    body: `<p>“${esc(G.displayName(g))}” isn’t finished yet. What should happen to it?</p>`,
    actions: [{ label: 'Cancel' }, { label: 'Discard it', value: 'discard', cls: 'btn-danger' }, { label: 'Finish & save', value: 'finish', cls: 'btn-primary', primary: true }],
    vertical: true,
  });
  if (!r) return false;
  if (r.value === 'finish') { markFinished(g); return 'finished'; }
  if (r.value === 'discard') {
    const ok = await confirmDlg('Discard this game?', 'Its scores will be deleted and it won’t appear in History.', 'Discard game', true);
    return ok ? 'discarded' : false;
  }
  return false;
}

async function newGame() {
  const r = await ensureNoActiveGame();
  if (!r) return;
  state.ui.setup = draftFrom(state.game || state.history[0]);
  if (r === 'discarded') state.game = null;
  state.ui.sel = null;
  go('setup');
}

async function rematch(id) {
  const src = gameById(id) || state.game;
  if (!src) return;
  const snapshot = G.clone(src);
  const r = await ensureNoActiveGame();
  if (!r) return;
  state.game = G.rematch(snapshot);
  state.ui.screen = 'game';
  selectCell(state.game.rounds[0].id, state.game.teams[0].id);
  commit();
  toast('Rematch — scores start at 0');
}

function reopen() {
  const g = state.game;
  if (!g) return;
  g.status = 'active';
  g.finishedAt = null;
  state.history = state.history.filter((h) => h.id !== g.id);
  const last = g.rounds[g.rounds.length - 1];
  if (G.roundState(last, g.teams) === 'complete') g.rounds.push(G.newRound());
  selectFirstBlank();
  state.ui.screen = 'game';
  commit();
  scrollToSel();
  toast('Game reopened');
}

async function resetScores() {
  const g = state.game;
  const ok = await confirmDlg('Reset all scores?', `Teams and all ${plural(g.rounds.length, 'round')} stay, but every score is cleared. This can’t be undone.`, 'Reset scores', true);
  if (!ok) return;
  g.rounds.forEach((r) => { r.scores = {}; });
  g.targetDismissed = false;
  selectCell(g.rounds[0].id, g.teams[0].id);
  commit();
  const w = $('#gridWrap');
  if (w) w.scrollTop = 0;
  toast('Scores reset');
}

async function roundMenu(rid) {
  const g = state.game;
  const i = g.rounds.findIndex((r) => r.id === rid);
  if (i < 0) return;
  const round = g.rounds[i];
  const has = G.roundEntered(round, g.teams) > 0;
  const r = await modal({
    title: `Round ${i + 1}`,
    body: menuList([
      { v: 'insert', icon: 'insert', label: 'Insert a round above' },
      { v: 'clear', icon: 'eraser', label: 'Clear this round’s scores' },
      { v: 'delete', icon: 'trash', label: 'Delete this round', danger: true },
    ]),
  });
  if (!r) return;
  if (r.value === 'insert') {
    const nr = G.newRound();
    g.rounds.splice(i, 0, nr);
    selectCell(nr.id, g.teams[0].id);
    commit();
  } else if (r.value === 'clear') {
    if (has && !(await confirmDlg(`Clear round ${i + 1}?`, 'Every team’s score for this round is removed.', 'Clear round', true))) return;
    round.scores = {};
    selectCell(round.id, g.teams[0].id);
    commit();
  } else if (r.value === 'delete') {
    if (has && !(await confirmDlg(`Delete round ${i + 1}?`, 'The row and its scores are removed. Later rounds move up.', 'Delete round', true))) return;
    if (g.rounds.length === 1) {
      round.scores = {};
    } else {
      g.rounds.splice(i, 1);
    }
    validateSel();
    commit();
  }
}

function addRound() {
  const g = state.game;
  const nr = G.newRound();
  g.rounds.push(nr);
  selectCell(nr.id, g.teams[0].id);
  commit();
  scrollToSel();
}

/** Drag-to-reorder for a vertical list. Uses pointer events so it works on touch. */
function enableDrag(list, onDrop) {
  list.addEventListener('pointerdown', (e) => {
    const handle = e.target.closest('.handle');
    if (!handle) return;
    const li = handle.closest('li');
    e.preventDefault();
    try { list.setPointerCapture(e.pointerId); } catch { /* older browsers */ }
    li.classList.add('dragging');
    const move = (ev) => {
      const y = ev.clientY;
      let before = null;
      for (const it of list.children) {
        if (it === li) continue;
        const r = it.getBoundingClientRect();
        if (y < r.top + r.height / 2) { before = it; break; }
      }
      const curNext = li.nextElementSibling;
      if (before !== curNext && !(before === null && li === list.lastElementChild)) list.insertBefore(li, before);
    };
    const up = () => {
      list.removeEventListener('pointermove', move);
      list.removeEventListener('pointerup', up);
      list.removeEventListener('pointercancel', up);
      li.classList.remove('dragging');
      onDrop([...list.children].map((x) => x.dataset.t));
    };
    list.addEventListener('pointermove', move);
    list.addEventListener('pointerup', up);
    list.addEventListener('pointercancel', up);
  });
}

function openTeams(focusId) {
  const g = state.game;
  modal({
    title: 'Teams & order',
    actions: [{ label: 'Done', value: 'done', cls: 'btn-primary' }],
    body: (el) => {
      el.innerHTML = `<p class="muted small">Top to bottom is left to right on the scoreboard. Drag the handle or use the arrows to reorder.</p>
        <ul class="team-list" id="teamList"></ul>
        <button type="button" class="btn btn-block" id="addTeam">${icon('plus')}Add team</button>
        <p class="muted small">A team added mid-game starts with blanks (counted as 0) for earlier rounds.</p>`;
      const list = el.querySelector('#teamList');
      const draw = () => {
        list.innerHTML = g.teams.map((t, i) => `<li data-t="${t.id}">
          <span class="handle" aria-hidden="true">${icon('grip')}</span>
          <button type="button" class="swatch" style="--c:${t.color}" data-a="color" aria-label="Change color for ${esc(t.name)}"></button>
          <input class="input" data-a="name" value="${esc(t.name)}" maxlength="40" aria-label="Team name" autocomplete="off">
          <button type="button" class="icon-btn" data-a="up" aria-label="Move ${esc(t.name)} earlier" ${i === 0 ? 'disabled' : ''}>${icon('up')}</button>
          <button type="button" class="icon-btn" data-a="down" aria-label="Move ${esc(t.name)} later" ${i === g.teams.length - 1 ? 'disabled' : ''}>${icon('down')}</button>
          <button type="button" class="icon-btn del" data-a="del" aria-label="Delete ${esc(t.name)}">${icon('trash')}</button>
        </li>`).join('');
      };
      draw();
      list.addEventListener('input', (e) => {
        const li = e.target.closest('li');
        const t = g.teams.find((x) => x.id === li.dataset.t);
        if (t && e.target.dataset.a === 'name') { t.name = e.target.value; commit(); }
      });
      list.addEventListener('click', async (e) => {
        const b = e.target.closest('button[data-a]');
        if (!b) return;
        const li = b.closest('li');
        const i = g.teams.findIndex((x) => x.id === li.dataset.t);
        const t = g.teams[i];
        const a = b.dataset.a;
        if (a === 'up' && i > 0) { [g.teams[i - 1], g.teams[i]] = [g.teams[i], g.teams[i - 1]]; }
        else if (a === 'down' && i < g.teams.length - 1) { [g.teams[i + 1], g.teams[i]] = [g.teams[i], g.teams[i + 1]]; }
        else if (a === 'color') {
          const c = await pickColor(t.color);
          if (!c) return;
          t.color = c;
        } else if (a === 'del') {
          if (g.teams.length === 1) { toast('A game needs at least one team'); return; }
          const has = g.rounds.some((r) => G.scoreOf(r, t.id) !== null);
          if (!(await confirmDlg(`Delete ${t.name || 'this team'}?`, has ? 'Their column and all their scores are removed.' : 'Their column is removed.', 'Delete team', true))) return;
          g.teams.splice(i, 1);
          g.rounds.forEach((r) => { delete r.scores[t.id]; });
          if (g.dealer && g.dealer.startId === t.id) g.dealer.startId = g.teams[0].id;
        } else return;
        draw();
        commit();
      });
      enableDrag(list, (ids) => {
        const byId = Object.fromEntries(g.teams.map((t) => [t.id, t]));
        g.teams = ids.map((id) => byId[id]).filter(Boolean);
        draw();
        commit();
      });
      el.querySelector('#addTeam').addEventListener('click', () => {
        if (g.teams.length >= G.MAX_TEAMS) { toast(`Up to ${G.MAX_TEAMS} teams`); return; }
        const t = { id: G.uid(), name: `Team ${g.teams.length + 1}`, color: nextColor(g.teams.map((x) => x.color)) };
        g.teams.push(t);
        draw();
        commit();
        const inp = list.querySelector(`li[data-t="${t.id}"] input`);
        if (inp) { inp.focus(); inp.select(); }
      });
    },
    onOpen: (d) => {
      if (focusId) {
        const inp = d.querySelector(`li[data-t="${focusId}"] input`);
        if (inp) { inp.focus(); inp.select(); }
      }
    },
    onClose: () => {
      g.teams.forEach((t, i) => { if (!t.name.trim()) t.name = `Team ${i + 1}`; else t.name = t.name.trim(); });
      commit();
    },
  });
}

function openGameSettings() {
  const g = state.game;
  if (!g) return;
  modal({
    title: 'Game settings',
    actions: [{ label: 'Done', value: 'done', cls: 'btn-primary' }],
    body: (el) => {
      el.innerHTML = `
        <label class="field"><span>Game name <em>(optional)</em></span>
          <input class="input" data-gs="name" maxlength="60" autocomplete="off" placeholder="${esc(G.defaultName(g))}" value="${esc(g.name)}"></label>
        <div class="field"><span>Winner</span><div class="seg" role="group" aria-label="Winner">
          <button type="button" data-gs-win="high" aria-pressed="${g.winMode !== 'low'}">Highest score</button>
          <button type="button" data-gs-win="low" aria-pressed="${g.winMode === 'low'}">Lowest score</button></div></div>
        <label class="field"><span>Target score <em>(optional)</em></span>
          <input class="input" type="number" inputmode="numeric" min="1" data-gs="target" placeholder="No target" value="${g.target ?? ''}"></label>
        <div class="field"><span>Quick-add buttons</span><div class="quick-inputs">
          ${g.quick.map((q, i) => `<input class="input" type="number" inputmode="numeric" min="1" data-gs="quick" data-i="${i}" value="${q}" aria-label="Quick button ${i + 1}">`).join('')}</div></div>
        <label class="switch"><input type="checkbox" data-gs="dealer" ${g.dealer.enabled ? 'checked' : ''}><span>Show dealer / first player</span></label>
        <label class="field" id="dealerStartField" ${g.dealer.enabled ? '' : 'hidden'}><span>Deals first in round 1</span>
          <select class="input" data-gs="dealerStart">${g.teams.map((t) => `<option value="${t.id}" ${t.id === g.dealer.startId ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>`;
      const onChange = (e) => {
        const k = e.target.dataset.gs;
        if (!k) return;
        const v = e.target.value;
        if (k === 'name') g.name = v;
        else if (k === 'target') { const n = G.toInt(v); g.target = n && n > 0 ? n : null; g.targetDismissed = false; }
        else if (k === 'quick') { const n = G.toInt(v); if (n && n > 0 && n < 100000) g.quick[Number(e.target.dataset.i)] = n; }
        else if (k === 'dealer') { g.dealer.enabled = e.target.checked; el.querySelector('#dealerStartField').hidden = !e.target.checked; }
        else if (k === 'dealerStart') g.dealer.startId = v;
        commit();
      };
      el.addEventListener('input', onChange);
      el.addEventListener('change', onChange);
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-gs-win]');
        if (!b) return;
        g.winMode = b.dataset.gsWin;
        el.querySelectorAll('[data-gs-win]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        commit();
      });
    },
    onClose: () => { g.quick = G.normQuick(g.quick); g.name = g.name.trim(); commit(); },
  });
}

async function openMenu() {
  const g = state.game;
  const r = await modal({
    title: G.displayName(g),
    body: menuList([
      { v: 'teams', icon: 'users', label: 'Teams & order' },
      { v: 'game', icon: 'sliders', label: 'Game settings' },
      '-',
      { v: 'finish', icon: 'flag', label: 'Finish game' },
      { v: 'new', icon: 'plus', label: 'New game' },
      { v: 'reset', icon: 'reset', label: 'Reset scores', danger: true },
      '-',
      { v: 'history', icon: 'history', label: 'History' },
      { v: 'settings', icon: 'settings', label: 'Settings' },
    ]),
  });
  if (!r) return;
  const map = {
    teams: () => openTeams(),
    game: openGameSettings,
    finish: finishFlow,
    new: newGame,
    reset: resetScores,
    history: () => go('history'),
    settings: openSettings,
  };
  if (map[r.value]) map[r.value]();
}

async function openSettings() {
  const persisted = await S.isPersisted();
  const s = state.settings;
  const wakeSupported = 'wakeLock' in navigator;
  const inst = installInfo();
  const storageText = EMBEDDED
    ? 'Saved in this browser only. Clearing your browser data removes it.'
    : persisted === true
    ? 'Protected — the browser won’t clear it on its own.'
    : persisted === false
      ? 'Not protected yet. Installing Tally to your home screen gives the best protection.'
      : 'This browser doesn’t report storage protection.';
  const seg = (key, opts) => `<div class="seg" role="group">${opts.map(([v, l]) => `<button type="button" data-set="${key}" data-v="${v}" aria-pressed="${s[key] === v}">${l}</button>`).join('')}</div>`;
  modal({
    title: 'Settings',
    actions: [{ label: 'Done', value: 'done', cls: 'btn-primary' }],
    body: (el, close) => {
      el.innerHTML = `
        <div class="field"><span>Theme</span>${seg('theme', [['system', 'Auto'], ['light', 'Light'], ['dark', 'Dark']])}</div>
        <div class="field"><span>Text size</span>${seg('size', [['m', 'Normal'], ['l', 'Large'], ['xl', 'Extra large']])}</div>
        <label class="switch"><input type="checkbox" id="setWake" ${s.wakeLock ? 'checked' : ''} ${wakeSupported ? '' : 'disabled'}>
          <span>Keep screen awake during a game${wakeSupported ? '' : '<br><small class="muted">Not supported in this browser</small>'}</span></label>
        <div class="card stack" style="box-shadow:none">
          <h2>Your data</h2>
          <p class="small">Games are saved only on this device, in this browser, after every tap.</p>
          <p class="small muted" id="storageStatus">${storageText}</p>
          ${!inst.standalone && inst.canPrompt ? `<button type="button" class="btn btn-sm" data-value="install">${icon('download')}Install app</button>` : ''}
          ${!inst.standalone && inst.ios ? '<p class="small muted">On iPhone and iPad: Share → Add to Home Screen. The installed app keeps its own separate storage.</p>' : ''}
        </div>
        <button type="button" class="btn btn-quiet-danger" id="clearHist" ${state.history.length ? '' : 'disabled'}>${icon('trash')}Clear history (${state.history.length})</button>
        <p class="muted small" style="text-align:center">Tally ${VERSION}</p>`;
      el.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-set]');
        if (b) {
          s[b.dataset.set] = b.dataset.v;
          el.querySelectorAll(`[data-set="${b.dataset.set}"]`).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
          commit();
          return;
        }
        if (e.target.closest('#clearHist')) {
          close();
          if (await confirmDlg('Clear all history?', `All ${plural(state.history.length, 'saved game')} will be deleted. This can’t be undone.`, 'Clear history', true)) {
            state.history = [];
            if (screen() === 'historyDetail') state.ui.screen = 'history';
            commit();
            toast('History cleared');
          }
        }
      });
      el.querySelector('#setWake').addEventListener('change', (e) => { s.wakeLock = e.target.checked; commit(); });
    },
  }).then((r) => { if (r && r.value === 'install') promptInstall(); });
}

async function renameGame(id) {
  const g = gameById(id);
  if (!g) return;
  const r = await modal({
    title: 'Name this game',
    body: `<label class="field"><span>Name</span><input class="input" name="gname" maxlength="60" autocomplete="off" placeholder="${esc(G.defaultName(g))}" value="${esc(g.name)}"></label>`,
    actions: [{ label: 'Cancel' }, { label: 'Save', value: 'ok', cls: 'btn-primary', primary: true }],
  });
  if (!r || r.value !== 'ok') return;
  const name = String(r.form.gname || '').trim();
  if (state.game && state.game.id === id) state.game.name = name;
  const h = state.history.find((x) => x.id === id);
  if (h) h.name = name;
  commit();
}

async function promptInstall() {
  if (!installPrompt) return;
  installPrompt.prompt();
  try { await installPrompt.userChoice; } catch { /* ignore */ }
  installPrompt = null;
  render();
}

/* =========================================================================
   Results & history
   ========================================================================= */

function resultsHTML(g, ctx) {
  const rows = G.standings(g);
  const win = rows.filter((r) => r.rank === 1);
  const played = G.roundsPlayed(g);
  const canShare = !EMBEDDED && typeof navigator.share === 'function';
  const headline = win.length > 1 ? 'It’s a tie!' : `${esc(win[0].team.name)} wins!`;
  return `<div class="page">
    <div class="card winner">
      <div class="trophy">${icon('trophy')}</div>
      <div class="wname" id="winnerName">${headline}</div>
      ${win.length > 1 ? `<div class="wsub">${win.map((r) => esc(r.team.name)).join(' & ')}</div>` : ''}
      <div style="margin-top:.5rem"><button type="button" class="gname" data-act="rename" data-id="${g.id}" aria-label="Rename game">${esc(G.displayName(g))} ${icon('edit')}</button></div>
      <div class="wsub">${plural(played, 'round')} · ${g.winMode === 'low' ? 'Lowest' : 'Highest'} score wins<br>${esc(G.longDate(g.finishedAt || g.updatedAt))}</div>
    </div>
    <ol class="standings" id="standings">${rows.map((r) => `<li class="${r.rank === 1 ? 'first' : ''}" style="--c:${r.team.color}">
      <span class="rk">${G.ordinal(r.rank)}</span><span class="dot"></span><span class="nm">${esc(r.team.name)}</span><span class="pts">${G.fmt(r.total)}</span></li>`).join('')}</ol>
    <div class="actions-grid">
      <button type="button" class="btn ${canShare ? '' : ''}" data-act="copy-results" data-id="${g.id}">${icon('copy')}Copy results</button>
      ${canShare ? `<button type="button" class="btn" data-act="share-results" data-id="${g.id}">${icon('share')}Share</button>` : ''}
      <button type="button" class="btn btn-primary ${canShare ? 'wide' : ''}" data-act="rematch" data-id="${g.id}" id="rematchBtn">${icon('reset')}Rematch</button>
      ${ctx === 'current' ? `<button type="button" class="btn wide" data-act="new-game" id="newGameBtn">${icon('plus')}New game</button>` : ''}
    </div>
    <details class="card"><summary>All ${plural(g.rounds.length, 'round')}</summary><div class="grid-static">${gridHTML(g, { editable: false })}</div></details>
    ${ctx === 'current'
    ? `<button type="button" class="btn btn-ghost" data-act="reopen" id="reopenBtn">${icon('edit')}Reopen game to keep playing</button>`
    : `<button type="button" class="btn btn-ghost btn-quiet-danger" data-act="hist-delete" data-id="${g.id}">${icon('trash')}Delete from history</button>`}
  </div>`;
}

function renderHistory() {
  const list = state.history;
  if (!list.length) {
    $('#screen-history').innerHTML = `<div class="page"><div class="empty">${icon('trophy')}<p>No finished games yet.<br>Finish a game and it shows up here.</p></div></div>`;
    return;
  }
  $('#screen-history').innerHTML = `<div class="page"><ul class="hist-list" id="histList">${list.map((h) => {
    const rows = G.standings(h);
    const win = rows.filter((r) => r.rank === 1);
    const played = G.roundsPlayed(h);
    const winText = win.length > 1 ? `Tie: ${win.map((r) => esc(r.team.name)).join(' & ')}` : esc(win[0].team.name);
    return `<li><button type="button" class="hist-item" data-act="hist-open" data-id="${h.id}">
      <div class="hn">${esc(G.displayName(h))}</div>
      <div class="hm">${esc(G.longDate(h.finishedAt || h.updatedAt))} · ${plural(played, 'round')}</div>
      <div class="hw">${icon('trophy')}${winText} — ${G.fmt(win[0].total)}</div>
      <div class="hs">${rows.filter((r) => r.rank !== 1).map((r) => `<span><i class="dot" style="--c:${r.team.color}"></i>${esc(r.team.name)} ${G.fmt(r.total)}</span>`).join('')}</div>
    </button></li>`;
  }).join('')}</ul></div>`;
}

async function histDelete(id) {
  const h = state.history.find((x) => x.id === id);
  if (!h) return;
  if (!(await confirmDlg('Delete from history?', `“${G.displayName(h)}” will be removed. This can’t be undone.`, 'Delete', true))) return;
  state.history = state.history.filter((x) => x.id !== id);
  state.ui.screen = 'history';
  commit();
  toast('Deleted');
}

/* =========================================================================
   Settings, wake lock, events
   ========================================================================= */

function applySettings() {
  const s = state.settings;
  const html = document.documentElement;
  // data-app-theme (not data-theme) so "Auto" defers to the OS or a host page's own theme.
  if (s.theme === 'light' || s.theme === 'dark') html.dataset.appTheme = s.theme;
  else delete html.dataset.appTheme;
  if (s.size === 'l' || s.size === 'xl') html.dataset.size = s.size;
  else delete html.dataset.size;
  const surface = getComputedStyle(html).getPropertyValue('--surface').trim();
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
    if (s.theme === 'light' || s.theme === 'dark') m.content = surface;
    else m.content = (m.media || '').includes('dark') ? '#181b24' : '#ffffff';
  });
}

let wakeRecheck = false;
let wakeError = null;
async function syncWakeLock() {
  if (!('wakeLock' in navigator)) return;
  if (wakePending) { wakeRecheck = true; return; } // re-run once the current request settles
  const want = !!state.settings.wakeLock && screen() === 'game' && document.visibilityState === 'visible';
  if (want === !!wakeLock) return;
  wakePending = true;
  try {
    if (want && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!want && wakeLock) {
      const w = wakeLock;
      wakeLock = null;
      await w.release();
    }
  } catch (e) {
    wakeLock = null;
    wakeError = e && e.message;
  } finally {
    wakePending = false;
    if (wakeRecheck) { wakeRecheck = false; syncWakeLock(); }
  }
}

const actions = {
  'go-history': () => go('history'),
  'go-back': () => {
    if (screen() === 'historyDetail') { go('history'); return; }
    state.ui.screen = state.ui.prev || 'setup';
    commit();
  },
  settings: openSettings,
  menu: openMenu,
  'game-settings': openGameSettings,
  finish: finishFlow,
  install: promptInstall,
  'install-dismiss': () => { state.settings.installHintDismissed = true; commit(); },

  'su-count': (el) => {
    const d = setupDraft();
    if (Number(el.dataset.d) > 0 && d.teams.length < G.MAX_TEAMS) d.teams.push({ name: '', color: nextColor(d.teams.map((t) => t.color)) });
    if (Number(el.dataset.d) < 0 && d.teams.length > 1) d.teams.pop();
    commit();
  },
  'su-color': async (el) => {
    const d = setupDraft();
    const i = Number(el.dataset.i);
    const c = await pickColor(d.teams[i].color);
    if (c) { d.teams[i].color = c; commit(); }
  },
  'su-win': (el) => { setupDraft().winMode = el.dataset.v; commit(); },
  'su-clear': () => { setupDraft().teams.forEach((t) => { t.name = ''; }); commit(); },
  start: startGame,

  cell: (el) => {
    const s = state.ui.sel;
    if (s && s.r === el.dataset.r && s.t === el.dataset.t) return;
    selectCell(el.dataset.r, el.dataset.t);
    commit();
    scrollToSel();
  },
  'add-round': addRound,
  'round-menu': (el) => roundMenu(el.dataset.r),
  'team-edit': (el) => openTeams(el.dataset.t),
  'target-dismiss': () => { state.game.targetDismissed = true; commit(); },
  'kp-done': () => { state.ui.sel = null; commit(); },
  'kp-digit': (el) => kpDigit(Number(el.dataset.d)),
  'kp-quick': (el) => kpQuick(Number(el.dataset.n)),
  'kp-minus': () => { state.ui.minus = !state.ui.minus; commit(); },
  'kp-back': kpBack,
  'kp-clear': kpClear,
  'kp-neg': kpNeg,
  'kp-next': kpNext,

  'copy-results': async (el) => {
    const g = gameById(el.dataset.id);
    if (g) toast((await copyText(G.resultsText(g))) ? 'Results copied' : 'Couldn’t copy', '');
  },
  'share-results': async (el) => {
    const g = gameById(el.dataset.id);
    if (!g) return;
    try { await navigator.share({ title: G.displayName(g), text: G.resultsText(g) }); } catch { /* cancelled */ }
  },
  rematch: (el) => rematch(el.dataset.id),
  'new-game': newGame,
  reopen,
  rename: (el) => renameGame(el.dataset.id),
  'hist-open': (el) => { state.ui.historyId = el.dataset.id; go('historyDetail'); },
  'hist-delete': (el) => histDelete(el.dataset.id),
};

function bindEvents() {
  $('#app').addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    const fn = actions[el.dataset.act];
    if (fn) { e.preventDefault(); fn(el, e); }
  });

  const setup = $('#screen-setup');
  setup.addEventListener('input', onSetupInput);
  setup.addEventListener('change', onSetupInput);
  setup.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
    e.preventDefault();
    const inputs = [...setup.querySelectorAll('input.input')];
    const next = inputs[inputs.indexOf(e.target) + 1];
    if (next && e.target.dataset.su !== 'quick' && e.target.dataset.su !== 'target') next.focus();
    else e.target.blur();
  });

  // Keyboard support for laptops / tablets with keyboards.
  document.addEventListener('keydown', (e) => {
    if (document.querySelector('dialog[open]')) return;
    if (screen() !== 'game' || !state.ui.sel) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key;
    if (/^[0-9]$/.test(k)) kpDigit(Number(k));
    else if (k === 'Backspace') kpBack();
    else if (k === 'Delete') kpClear();
    else if (k === 'Enter' || k === 'Tab') kpNext();
    else if (k === '-') kpNeg();
    else if (k === 'Escape') { state.ui.sel = null; commit(); }
    else if (k === 'ArrowUp') moveSel(-1, 0);
    else if (k === 'ArrowDown') moveSel(1, 0);
    else if (k === 'ArrowLeft') moveSel(0, -1);
    else if (k === 'ArrowRight') moveSel(0, 1);
    else return;
    e.preventDefault();
  });

  // Extra safety: flush on the way out (saves already happen on every change).
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') save();
    syncWakeLock();
  });
  window.addEventListener('pagehide', save);

  // Another tab changed the data: adopt it so the two don't overwrite each other.
  window.addEventListener('storage', (e) => {
    if (e.key !== S.KEY || !e.newValue) return;
    const s = S.parse(e.newValue);
    if (s) { state = s; render(); }
  });

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installPrompt = e;
    if (screen() === 'setup') render();
  });
  window.addEventListener('appinstalled', () => { installPrompt = null; render(); });

  window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applySettings);
}

function init() {
  bindEvents();
  if (loaded.from === 'backup') {
    save();
    setTimeout(() => toast('Recovered your game from the backup copy'), 400);
  }
  render();
  if (screen() === 'game') scrollToSel();
  if (state.game) S.requestPersist();
  if (!EMBEDDED && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => { /* offline support unavailable */ });
  }
  // Handy for debugging and used by the automated tests.
  window.__tally = { get state() { return state; }, get wakeLockActive() { return !!wakeLock; }, get wakeLockError() { return wakeError; }, version: VERSION };
}

init();
