// game.js — pure game logic. No DOM access, so it can be unit-tested in Node.

export const PALETTE = [
  '#e5484d', '#3e63dd', '#30a46c', '#f76b15', '#8e4ec6', '#12a594',
  '#d6409f', '#d4a017', '#0090ff', '#978365', '#5b5bd6', '#65a30d',
];

export const DEFAULT_QUICK = [1, 5, 10, 25];
export const MAX_TEAMS = 20;

export function uid() {
  const rand = Math.random().toString(36).slice(2, 9);
  return rand + Date.now().toString(36).slice(-4);
}

export function newRound() {
  return { id: uid(), scores: {} };
}

/** Parse a positive/negative integer, or return null. */
export function toInt(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

export function normQuick(q) {
  const out = DEFAULT_QUICK.slice();
  if (Array.isArray(q)) {
    for (let i = 0; i < 4; i++) {
      const n = toInt(q[i]);
      if (n !== null && n > 0 && n < 100000) out[i] = n;
    }
  }
  return out;
}

export function createGame(opts = {}) {
  const src = Array.isArray(opts.teams) && opts.teams.length ? opts.teams : [{}, {}];
  const teams = src.slice(0, MAX_TEAMS).map((t, i) => ({
    id: uid(),
    name: String(t.name || '').trim() || `Team ${i + 1}`,
    color: t.color || PALETTE[i % PALETTE.length],
  }));
  const now = Date.now();
  const target = toInt(opts.target);
  return {
    id: uid(),
    name: String(opts.name || '').trim(),
    createdAt: now,
    updatedAt: now,
    finishedAt: null,
    status: 'active',
    teams,
    rounds: [newRound()],
    winMode: opts.winMode === 'low' ? 'low' : 'high',
    target: target && target > 0 ? target : null,
    targetDismissed: false,
    quick: normQuick(opts.quick),
    dealer: { enabled: !!opts.dealer, startId: teams[0].id },
  };
}

/** Same teams, order and rules — fresh scores. */
export function rematch(game) {
  return createGame({
    name: '',
    teams: game.teams.map((t) => ({ name: t.name, color: t.color })),
    winMode: game.winMode,
    target: game.target,
    quick: game.quick,
    dealer: game.dealer && game.dealer.enabled,
  });
}

export function scoreOf(round, teamId) {
  const v = round && round.scores ? round.scores[teamId] : undefined;
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

export function setScore(round, teamId, value) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    delete round.scores[teamId];
  } else {
    round.scores[teamId] = value === 0 ? 0 : value; // normalise -0
  }
}

export function roundEntered(round, teams) {
  return teams.reduce((n, t) => n + (scoreOf(round, t.id) === null ? 0 : 1), 0);
}

export function roundState(round, teams) {
  const n = roundEntered(round, teams);
  if (n === 0) return 'empty';
  return n === teams.length ? 'complete' : 'partial';
}

export function anyScore(game) {
  return game.rounds.some((r) => roundEntered(r, game.teams) > 0);
}

export function roundsPlayed(game) {
  return game.rounds.filter((r) => roundEntered(r, game.teams) > 0).length;
}

/**
 * Totals include partial rounds (blank counts as 0).
 * cum[i][teamId] = running total through round i.
 */
export function compute(game) {
  const totals = {};
  game.teams.forEach((t) => { totals[t.id] = 0; });
  const cum = [];
  const status = [];
  for (const r of game.rounds) {
    const row = {};
    for (const t of game.teams) {
      const v = scoreOf(r, t.id);
      if (v !== null) totals[t.id] += v;
      row[t.id] = totals[t.id];
    }
    cum.push(row);
    status.push(roundState(r, game.teams));
  }
  return { totals, cum, status };
}

/** Competition ranking (1, 1, 3). Returns [{team, total, rank}] best first. */
export function standings(game, totals = compute(game).totals) {
  const dir = game.winMode === 'low' ? 1 : -1;
  const list = game.teams.map((team, order) => ({ team, total: totals[team.id], order }));
  list.sort((a, b) => (a.total - b.total) * dir || a.order - b.order);
  let rank = 0;
  list.forEach((row, i) => {
    if (i === 0 || row.total !== list[i - 1].total) rank = i + 1;
    row.rank = rank;
  });
  return list;
}

export function rankMap(game, totals) {
  const m = {};
  standings(game, totals).forEach((r) => { m[r.team.id] = r.rank; });
  return m;
}

export function winners(game) {
  return standings(game).filter((r) => r.rank === 1).map((r) => r.team);
}

export function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

export function dealerFor(game, roundIndex) {
  if (!game.dealer || !game.dealer.enabled || !game.teams.length) return null;
  let start = game.teams.findIndex((t) => t.id === game.dealer.startId);
  if (start < 0) start = 0;
  return game.teams[(start + roundIndex) % game.teams.length].id;
}

/** Which teams have reached the target score (if one is set). */
export function targetHits(game, totals = compute(game).totals) {
  if (!game.target) return [];
  return game.teams.filter((t) => totals[t.id] >= game.target);
}

export function shortDate(ts) {
  const d = new Date(ts);
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

export function longDate(ts) {
  const d = new Date(ts);
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
    + ' · ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

export function defaultName(game) {
  const n = game.teams.length;
  return `${shortDate(game.createdAt)} · ${n} team${n === 1 ? '' : 's'}`;
}

export function displayName(game) {
  return game.name && game.name.trim() ? game.name.trim() : defaultName(game);
}

/** Drop empty rounds from the end (keep at least one). */
export function trimTrailingEmpty(game) {
  while (game.rounds.length > 1 && roundEntered(game.rounds[game.rounds.length - 1], game.teams) === 0) {
    game.rounds.pop();
  }
}

export function fmt(n) {
  if (n === null || n === undefined) return '';
  const abs = Math.abs(n).toLocaleString('en-US');
  return n < 0 ? '−' + abs : abs;
}

export function resultsText(game) {
  const rows = standings(game);
  const win = rows.filter((r) => r.rank === 1).map((r) => r.team.name);
  const lines = [];
  lines.push(`\u{1F3C6} ${displayName(game)}`);
  lines.push(win.length > 1 ? `Tie: ${win.join(' & ')}` : `Winner: ${win[0]}`);
  lines.push('');
  rows.forEach((r) => lines.push(`${ordinal(r.rank)}  ${r.team.name} — ${fmt(r.total)}`));
  lines.push('');
  const played = roundsPlayed(game);
  lines.push(`${played} round${played === 1 ? '' : 's'} · ${game.winMode === 'low' ? 'Lowest' : 'Highest'} score wins · ${shortDate(game.finishedAt || game.updatedAt || game.createdAt)}`);
  return lines.join('\n');
}

export function clone(o) {
  return JSON.parse(JSON.stringify(o));
}
