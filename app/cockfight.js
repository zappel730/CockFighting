/* Cock Fight: a quota game. Each player's quota is 36 minus their USGA course handicap for the tees they play;
   they earn points for each hole result (the organizer sets the points) and try to beat their quota.
   Used by the events page (setup) and, later, by the scorer. Works in the browser
   (window.Cockfight) and in Node (require). */
(function (root) {
  // [key, name, strokes relative to par]
  const RESULTS = [
    ['albatross', 'Double eagle', -3],
    ['eagle', 'Eagle', -2],
    ['birdie', 'Birdie', -1],
    ['par', 'Par', 0],
    ['bogey', 'Bogey', 1],
    ['double', 'Double bogey', 2],
    ['triple', 'Triple bogey or worse', 3]
  ];
  // Standard quota points: a par is worth 2, so 18 pars = 36.
  const DEFAULT_POINTS = { albatross: 16, eagle: 8, birdie: 4, par: 2, bogey: 1, double: 0, triple: 0 };
  const QUOTA_BASE = 36;
  const MIN = -50, MAX = 50;

  // Which result a score is. Anything 3 or more under par counts as a double eagle,
  // anything 3 or more over counts as "triple bogey or worse". A hole in one is scored by strokes (on a par 3, an eagle).
  function result(strokes, par) {
    if (strokes == null || strokes === '' || !par) return null;
    const d = Math.round(strokes) - par;
    if (d <= -3) return 'albatross';
    if (d >= 3) return 'triple';
    return RESULTS.find(r => r[2] === d)[0];
  }

  // A complete, safe points table: missing or bad values fall back to the defaults, numbers are kept
  // between -50 and 50 and rounded to the nearest half point.
  function normalize(points) {
    const out = {};
    for (const [k] of RESULTS) {
      const v = points && points[k] !== '' && points[k] != null ? Number(points[k]) : NaN;
      out[k] = isFinite(v) ? Math.min(MAX, Math.max(MIN, Math.round(v * 2) / 2)) : DEFAULT_POINTS[k];
    }
    return out;
  }

  // Points for one score on one hole, or null if there's no score yet.
  function points(strokes, par, table) {
    const r = result(strokes, par);
    return r ? normalize(table)[r] : null;
  }

  const fmt = v => (v > 0 ? '+' + v : String(v));

  // ---- tees, course handicap and quota ----
  // A tee set: { id, name, rating (course rating), slope, par }. Limits follow the USGA's ranges for 18 holes.
  const TEE_LIMITS = { rating: [55, 85], slope: [55, 155], par: [54, 80] };
  function teeProblem(t) {
    if (!t || !String(t.name || '').trim()) return 'name';
    for (const k of ['rating', 'slope', 'par']) {
      const v = Number(t[k]), [lo, hi] = TEE_LIMITS[k];
      if (t[k] === '' || t[k] == null || !isFinite(v) || v < lo || v > hi) return k;
    }
    return null;
  }
  // USGA (World Handicap System): Handicap Index × Slope ÷ 113 + (Course Rating − Par), rounded to the nearest
  // whole number. A plus handicap is a negative index here (+2.0 is -2). Returns null when anything is missing.
  function courseHandicap(index, tee) {
    if (index === '' || index == null || !isFinite(Number(index)) || !tee || teeProblem(tee)) return null;
    const raw = Number(index) * Number(tee.slope) / 113 + (Number(tee.rating) - Number(tee.par));
    return Math.round(raw + 1e-9);
  }
  function quota(index, tee) { const ch = courseHandicap(index, tee); return ch == null ? null : QUOTA_BASE - ch; }

  // ---- the round: playing handicap, quotas, leaderboards and skins ----
  const HOLES = 18;
  const round1 = x => (Math.round(x * 10 + (x >= 0 ? 1e-9 : -1e-9)) / 10) || 0;
  // Organizer's handicap allowance (a percentage of course handicap), rounded to a whole number.
  function playingHandicap(ch, allowance) {
    if (ch == null) return null;
    const a = allowance == null || allowance === '' ? 100 : Number(allowance);
    return Math.round(ch * a / 100 + 1e-9);
  }
  // Handicap strokes a player gets on a hole with stroke index si (1 = hardest). Plus handicaps give strokes back,
  // starting on the easiest holes.
  function strokesOn(ph, si) {
    if (ph == null || !si) return 0;
    if (ph >= 0) return Math.floor(ph / HOLES) + (si <= ph % HOLES ? 1 : 0);
    const p = -ph;
    return -(Math.floor(p / HOLES) + (si > HOLES - (p % HOLES) ? 1 : 0)) || 0;
  }
  // Hole pars (and stroke indexes) are either all filled in correctly or left empty.
  function holesProblem(par, si) {
    const filled = a => Array.isArray(a) && a.some(v => v !== '' && v != null);
    if (filled(par) && (par.length !== HOLES || par.some(v => !(Number(v) >= 3 && Number(v) <= 6 && Number.isInteger(Number(v)))))) return 'par';
    if (filled(si)) {
      const n = (si || []).map(Number);
      if (si.length !== HOLES || new Set(n).size !== HOLES || n.some(v => !(Number.isInteger(v) && v >= 1 && v <= HOLES))) return 'si';
    }
    return null;
  }
  const MAX_ROUNDS = 4;
  // Games in an event. Older events stored one "skins" setting with a net flag; that becomes gross or net skins.
  function gamesNorm(g) {
    g = g || {};
    const out = { team: g.team !== false, individual: g.individual !== false, gross: { on: false, carry: true, mode: 'individual' }, net: { on: false, carry: true, mode: 'individual' } };
    if (g.skins && !g.gross && !g.net && g.skins.on) out[g.skins.net ? 'net' : 'gross'] = { on: true, carry: g.skins.carry !== false, mode: 'individual' };
    for (const k of ['gross', 'net']) if (g[k]) out[k] = { on: !!g[k].on, carry: g[k].carry !== false, mode: SKIN_MODES[g[k].mode] ? g[k].mode : 'individual' };
    return out;
  }
  // How a skins game is played: each player on their own, each team's low score on the hole, or each team's scores added up.
  const SKIN_MODES = { individual: 'Individual', best: 'Team best ball', combined: 'Team combined' };
  const DEFAULT_GAMES = gamesNorm({});
  // Which skins a player is in: 'both', 'gross', 'net' or 'none'. Players the organizer hasn't set are in every skins game.
  const skinsChoice = (setup, id) => ((setup && setup.skinsIn) || {})[id] || 'both';
  const inSkins = (setup, id, type) => { const c = skinsChoice(setup, id); return c === 'both' || c === type; };

  // One skins game for one round: lowest score on a hole wins it outright, ties carry over if the organizer chose that.
  // mode 'best': each team's low score among its players in these skins. mode 'combined': each team's scores added up;
  // a team plays only if all its players are in these skins, and a hole counts for it once they all have a score there.
  // Team winners are keyed 'team-<n>', and members['team-<n>'] lists the players who share that team's skins money.
  function skinsGame(P, si, net, carry, eligible, mode, teams) {
    const useNet = net && !holesProblem([], si) && si.length === HOLES;
    mode = SKIN_MODES[mode] ? mode : 'individual';
    const team = mode !== 'individual', list = teams && Array.isArray(teams.list) ? teams.list.filter(t => t.length) : [];
    const out = { holes: [], won: {}, carry: 0, net: !!net, mode, members: {}, ready: (!net || useNet) && (!team || list.length > 0), why: net && !useNet ? 'si' : team && !list.length ? 'teams' : null, total: 0 };
    if (!out.ready) return out;
    const byId = Object.fromEntries(P.map(p => [p.id, p]));
    const score = (p, h) => (p.strokes[h] ? p.strokes[h] - (useNet ? strokesOn(p.ph, Number(si[h])) : 0) : null);
    const sides = team
      ? list.map((ids, i) => ({ id: 'team-' + (i + 1), ps: ids.map(id => byId[id]).filter(p => p && eligible(p.id)), all: ids.every(id => eligible(id)) }))
          .filter(t => t.ps.length && (mode === 'best' || t.all))
      : [];
    sides.forEach(t => { out.members[t.id] = t.ps.map(p => p.id); });
    const entries = h => (team
      ? sides.map(t => {
          const v = t.ps.map(p => score(p, h));
          if (mode === 'combined') return v.some(x => x == null) ? null : { id: t.id, s: v.reduce((a, x) => a + x, 0) };
          const got = v.filter(x => x != null); return got.length ? { id: t.id, s: Math.min(...got) } : null;
        }).filter(Boolean)
      : P.filter(p => eligible(p.id) && p.strokes[h]).map(p => ({ id: p.id, s: score(p, h) })));
    let c = 0;
    for (let h = 0; h < HOLES; h++) {
      const e = entries(h);
      if (!e.length) { out.holes.push({ hole: h + 1, winner: null, played: false }); continue; }
      const low = Math.min(...e.map(x => x.s)), w = e.filter(x => x.s === low);
      if (w.length === 1) {
        const value = 1 + c; c = 0;
        out.won[w[0].id] = (out.won[w[0].id] || 0) + value; out.total += value;
        out.holes.push({ hole: h + 1, winner: w[0].id, score: low, value, played: true });
      } else {
        if (carry) c++;
        out.holes.push({ hole: h + 1, winner: null, tied: w.map(x => x.id), score: low, played: true });
      }
    }
    out.carry = c;
    return out;
  }

  // setup: { points, allowance, par: [18], si: [18], games }
  // players: [{ id, name, ch (course handicap or null), strokes: [18] }]
  // teams: { list: [[ids]], mode: 'combined' | 'best', count }
  // Every "diff" is points minus quota so far: while a round is in progress the quota is counted per hole played
  // (quota / 18 for each hole), so +2 after 9 holes means 2 points ahead of the pace to make quota.
  function standings(setup, players, teams) {
    const pts = normalize(setup && setup.points), par = (setup && setup.par) || [], si = (setup && setup.si) || [];
    const hasPar = !holesProblem(par, []) && par.length === HOLES && par.every(v => v !== '' && v != null);
    const P = players.map(p => {
      const ph = playingHandicap(p.ch, setup && setup.allowance);
      const quota = ph == null ? null : QUOTA_BASE - ph;
      const strokes = Array.from({ length: HOLES }, (_, h) => { const v = p.strokes && p.strokes[h]; return v ? Number(v) : null; });
      const hp = strokes.map((s, h) => (s && hasPar ? points(s, Number(par[h]), pts) : null));
      const thru = hp.filter(v => v != null).length;
      const total = hp.reduce((a, v) => a + (v || 0), 0);
      const hd = hp.map(v => (v == null || quota == null ? null : v - quota / HOLES));   // +/- on each hole
      return { id: p.id, name: p.name, ph, quota, strokes, hp, hd, thru, total, done: thru === HOLES, diff: quota == null ? null : round1(total - quota * thru / HOLES) };
    });
    const byId = Object.fromEntries(P.map(p => [p.id, p]));
    const individual = P.filter(p => p.quota != null && p.thru).sort((a, b) => b.diff - a.diff || b.thru - a.thru || a.name.localeCompare(b.name));

    let team = [];
    if (teams && Array.isArray(teams.list)) {
      team = teams.list.map((ids, i) => {
        const m = ids.map(id => byId[id]).filter(Boolean);
        const count = teams.mode === 'best' ? Math.max(1, Math.min(Number(teams.count) || 1, m.length)) : m.length;
        const ok = m.length && m.every(p => p.quota != null);
        let diff = null, total = null;
        const hd = Array(HOLES).fill(null);
        if (ok && count >= m.length) {
          for (let h = 0; h < HOLES; h++) m.forEach(p => { if (p.hd[h] != null) hd[h] = (hd[h] || 0) + p.hd[h]; });
          diff = round1(m.reduce((a, p) => a + p.diff, 0));
          total = m.reduce((a, p) => a + p.total, 0);
        } else if (ok) {
          let d = 0, t = 0;
          for (let h = 0; h < HOLES; h++) {
            const v = m.filter(p => p.hp[h] != null).map(p => ({ adj: p.hp[h] - p.quota / HOLES, raw: p.hp[h] })).sort((a, b) => b.adj - a.adj).slice(0, count);
            v.forEach(x => { d += x.adj; t += x.raw; hd[h] = (hd[h] || 0) + x.adj; });
          }
          diff = round1(d); total = t;
        }
        const thru = Math.max(0, ...m.map(p => p.thru));
        return { n: i + 1, ids: m.map(p => p.id), count, quota: ok ? m.reduce((a, p) => a + p.quota, 0) : null, total, diff, thru, hd,
          ph: ok ? m.reduce((a, p) => a + p.ph, 0) : null, done: m.every(p => p.done) };
      }).filter(t => t.ids.length);
      team.sort((a, b) => (a.diff == null) - (b.diff == null) || (b.diff || 0) - (a.diff || 0) || a.n - b.n);
    }

    const G = gamesNorm(setup && setup.games);
    const skins = {
      gross: G.gross.on ? skinsGame(P, si, false, G.gross.carry, id => inSkins(setup, id, 'gross'), G.gross.mode, teams) : null,
      net: G.net.on ? skinsGame(P, si, true, G.net.carry, id => inSkins(setup, id, 'net'), G.net.mode, teams) : null
    };
    return { players: P, byId, individual, team, skins, hasPar };
  }

  // ---- tiebreakers ----
  // setup.tiebreak: { method, then }. method: 'split' (tied players share the money), 'cards' (matching cards:
  // +/- on holes 10-18, then 13-18, 16-18, then the 18th), 'hardest' (+/- hole by hole from stroke index 1 up),
  // 'lowhc' / 'highhc' (lower or higher playing handicap wins; a team's is its players' total) or 'manual'
  // (the organizer settles it, after a playoff or a coin flip). then: 'split' or 'manual', for ties the method can't break.
  // Ties are only broken once everyone in them has finished (every round, for overall). For overall, cards are the final round's.
  // setup.tieOrder: { 'individual|r1': [ids in the order the organizer put them], 'team|all': ['3', '1'] (team numbers) }.
  const TIEBREAKS = { split: 'Split the money', cards: 'Matching cards (back 9, 6, 3, last hole)', hardest: 'Matching cards, hardest holes first', lowhc: 'Lower handicap wins', highhc: 'Higher handicap wins', manual: 'Organizer decides (playoff or coin flip)' };
  const TB_SHORT = { cards: 'matching cards', hardest: 'hardest holes', lowhc: 'lower handicap', highhc: 'higher handicap', manual: 'organizer’s call' };
  function tiebreakOf(setup) {
    const t = (setup && setup.tiebreak) || {};
    const method = TIEBREAKS[t.method] ? t.method : 'split';
    const then = method === 'split' || method === 'manual' ? 'split' : t.then === 'manual' ? 'manual' : 'split';
    return { method, then };
  }
  const usesManual = setup => { const t = tiebreakOf(setup); return t.method === 'manual' || t.then === 'manual'; };
  const r2 = x => Math.round(x * 100) / 100;
  const sumH = (hd, from) => r2(hd.slice(from).reduce((a, v) => a + (v || 0), 0));
  // A list of numbers for each row; higher wins, compared left to right.
  function tbKey(step, row, setup, order) {
    const hd = row.hd || [];
    if (step === 'cards') return [sumH(hd, 9), sumH(hd, 12), sumH(hd, 15), sumH(hd, 17)];
    if (step === 'hardest') {
      const si = (setup && setup.si) || [];
      if (si.length !== HOLES) return [];
      return Array.from({ length: HOLES }, (_, k) => si.indexOf(k + 1)).map(h => (h < 0 ? 0 : r2(hd[h] || 0)));
    }
    if (step === 'lowhc') return row.ph == null ? [] : [-row.ph];
    if (step === 'highhc') return row.ph == null ? [] : [row.ph];
    if (step === 'manual') { const i = order.indexOf(rowKey(row)); return [i < 0 ? -Infinity : -i]; }
    return [];
  }
  const rowKey = row => (row.id != null ? String(row.id) : String(row.n));
  const cmpKeys = (a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const x = a[i] ?? 0, y = b[i] ?? 0; if (x !== y) return y - x; } return 0; };
  // Splits one tied group into ordered groups, using each step in turn on whatever is still tied.
  function breakGroup(group, steps, setup, order) {
    if (group.length < 2 || !steps.length) return [group];
    const [step, ...rest] = steps;
    const keyed = group.map(row => ({ row, k: tbKey(step, row, setup, order) })).sort((a, b) => cmpKeys(a.k, b.k));
    const parts = [];
    keyed.forEach((x, i) => { if (i && !cmpKeys(keyed[i - 1].k, x.k)) parts[parts.length - 1].push(x.row); else parts.push([x.row]); });
    if (parts.length > 1) group.forEach(row => { row.tb = TB_SHORT[step]; });
    return parts.flatMap(p => breakGroup(p, rest, setup, order));
  }
  // Puts a ranked list (best first) into its final order and gives every row pos (its place) and tie (shares it).
  function rankRows(rows, setup, key) {
    const t = tiebreakOf(setup), steps = [t.method, t.then].filter(x => x !== 'split');
    const order = ((setup && setup.tieOrder) || {})[key] || [];
    const live = rows.filter(r => r.thru && r.diff != null), rest = rows.filter(r => !(r.thru && r.diff != null));
    const out = [];
    let i = 0;
    while (i < live.length) {
      let j = i; while (j < live.length && live[j].diff === live[i].diff) j++;
      const group = live.slice(i, j);
      const parts = group.length > 1 && group.every(r => r.done) ? breakGroup(group, steps, setup, order.map(String)) : [group];
      parts.forEach(p => { const pos = out.length + 1; p.forEach(r => { r.pos = pos; r.tie = p.length > 1; out.push(r); }); });
      i = j;
    }
    rest.forEach(r => { r.pos = null; r.tie = false; out.push(r); });
    rows.splice(0, rows.length, ...out);
    return rows;
  }

  // ---- several rounds ----
  // players: [{ id, name, ch, cards: [[18 holes] per round] }] (or strokes for a one-round event)
  const cardsOf = p => (Array.isArray(p.cards) ? p.cards : [p.strokes || []]);
  const roundsOf = setup => Math.max(1, Math.min(MAX_ROUNDS, Math.round(Number(setup && setup.rounds) || 1)));
  function eventResults(setup, players, teams) {
    const R = roundsOf(setup);
    const rounds = [];
    for (let r = 0; r < R; r++) rounds.push(standings(setup, players.map(p => ({ id: p.id, name: p.name, ch: p.ch, strokes: cardsOf(p)[r] || [] })), teams));
    // Overall: add up each round's points, quota and +/- (rounds not started yet count nothing).
    const individual = players.map(p => {
      const rs = rounds.map(x => x.byId[p.id]), q = rs[0].quota, thru = rs.reduce((a, x) => a + x.thru, 0);
      if (q == null || !thru) return null;
      const played = rs.filter(x => x.thru).length;
      const last = rs.filter(x => x.thru).pop();
      return { id: p.id, name: p.name, quota: q * played, total: rs.reduce((a, x) => a + x.total, 0), thru, rounds: played, diff: round1(rs.reduce((a, x) => a + (x.thru ? x.diff : 0), 0)),
        hd: last.hd, ph: rs[0].ph, done: rs.every(x => x.done) };
    }).filter(Boolean).sort((a, b) => b.diff - a.diff || b.thru - a.thru || a.name.localeCompare(b.name));
    const team = rounds[0].team.map(t0 => {
      const ts = rounds.map(x => x.team.find(t => t.n === t0.n)).filter(t => t && t.thru);
      if (!ts.length || ts.some(t => t.diff == null)) return { n: t0.n, ids: t0.ids, count: t0.count, quota: null, total: null, diff: null, thru: 0 };
      return { n: t0.n, ids: t0.ids, count: t0.count, quota: t0.quota == null ? null : t0.quota * ts.length, total: ts.reduce((a, t) => a + t.total, 0),
        diff: round1(ts.reduce((a, t) => a + t.diff, 0)), thru: ts.reduce((a, t) => a + t.thru, 0), rounds: ts.length,
        hd: ts[ts.length - 1].hd, ph: t0.ph, done: rounds.every(x => (x.team.find(t => t.n === t0.n) || {}).done) };
    }).sort((a, b) => (a.diff == null) - (b.diff == null) || (b.diff || 0) - (a.diff || 0) || a.n - b.n);
    rounds.forEach((x, i) => { rankRows(x.individual, setup, 'individual|r' + (i + 1)); rankRows(x.team, setup, 'team|r' + (i + 1)); });
    rankRows(individual, setup, 'individual|all'); rankRows(team, setup, 'team|all');
    return { R, rounds, overall: { individual, team } };
  }

  // ---- money ----
  // money: { buyin, grossBuyin, netBuyin, lines: [{ game: 'team'|'individual'|'gross'|'net', scope: 'r1'..'r4'|'all', place, unit: '%'|'$', value }] }
  // A percent is a share of that game's pot: everyone's buy-in for team and individual games; the skins buy-ins of the
  // players in those skins for skins (or the main pot if there's no skins buy-in). Place lines pay by rank, and tied
  // players or teams share the money for the places they cover. A team's winnings are split evenly among its players.
  // Skins lines are split by skins won in that round (or in all rounds for "all").
  const money2 = x => Math.round(x * 100 + (x >= 0 ? 1e-9 : -1e-9)) / 100;
  const num = v => { const n = Number(v); return isFinite(n) && n > 0 ? n : 0; };
  const GAME_NAMES = { team: 'Team', individual: 'Individual', gross: 'Gross skins', net: 'Net skins' };
  function payouts(setup, players, results) {
    const m = (setup && setup.money) || {}, G = gamesNorm(setup && setup.games);
    const inG = id => G.gross.on && inSkins(setup, id, 'gross'), inN = id => G.net.on && inSkins(setup, id, 'net');
    const buy = num(m.buyin), gb = num(m.grossBuyin), nb = num(m.netBuyin);
    const pots = { main: money2(buy * players.length), gross: money2(gb * players.filter(p => inG(p.id)).length), net: money2(nb * players.filter(p => inN(p.id)).length) };
    const potOf = game => (game === 'gross' ? (gb ? 'gross' : 'main') : game === 'net' ? (nb ? 'net' : 'main') : 'main');
    const lines = (Array.isArray(m.lines) ? m.lines : []).filter(l => GAME_NAMES[l.game] && num(l.value))
      .filter(l => l.scope === 'all' ? results.R > 1 : Number(String(l.scope).slice(1)) <= results.R);
    const amountOf = l => money2(l.unit === '%' ? pots[potOf(l.game)] * num(l.value) / 100 : num(l.value));
    const won = {}, add = (id, a) => { won[id] = money2((won[id] || 0) + a); };
    const groups = [], allocated = { main: 0, gross: 0, net: 0 }, unsettled = [], manual = usesManual(setup);
    let unclaimed = 0;
    const scopeName = sc => (sc === 'all' ? 'Overall' : 'Round ' + String(sc).slice(1));
    const keys = [...new Set(lines.map(l => l.game + '|' + l.scope))];
    for (const key of keys) {
      const [game, scope] = key.split('|'), ls = lines.filter(l => l.game === game && l.scope === scope);
      ls.forEach(l => { allocated[potOf(game)] = money2(allocated[potOf(game)] + amountOf(l)); });
      const label = GAME_NAMES[game] + (results.R > 1 ? ' · ' + scopeName(scope) : '');
      const rows = [];
      if (game === 'gross' || game === 'net') {
        const total = ls.reduce((a, l) => a + amountOf(l), 0);
        const games = (scope === 'all' ? results.rounds : [results.rounds[Number(scope.slice(1)) - 1]]).map(r => r.skins[game]).filter(Boolean);
        const count = {}, members = {};
        games.forEach(g => Object.entries(g.won).forEach(([id, n]) => { count[id] = (count[id] || 0) + n; if (g.members && g.members[id]) members[id] = g.members[id]; }));
        const skins = Object.values(count).reduce((a, n) => a + n, 0);
        if (!skins) unclaimed = money2(unclaimed + total);
        Object.entries(count).sort((a, b) => b[1] - a[1]).forEach(([id, n]) => {
          const a = money2(total * n / skins), ids = members[id] || [id];
          ids.forEach(x => add(x, a / ids.length));
          rows.push({ ids, team: members[id] ? Number(id.slice(5)) : null, what: n + ' skin' + (n === 1 ? '' : 's'), amount: a });
        });
        groups.push({ game, scope, label, total: money2(total), perSkin: skins ? money2(total / skins) : null, rows });
        continue;
      }
      const byPlace = {}; ls.forEach(l => { const pl = Math.max(1, Math.round(Number(l.place) || 1)); byPlace[pl] = (byPlace[pl] || 0) + amountOf(l); });
      const src = scope === 'all' ? results.overall : results.rounds[Number(scope.slice(1)) - 1];
      const ranked = (game === 'team' ? src.team : src.individual).filter(x => x.thru && x.diff != null);
      let i = 0;
      while (i < ranked.length) {
        let j = i; while (j < ranked.length && (ranked[j].pos != null ? ranked[j].pos === ranked[i].pos : ranked[j].diff === ranked[i].diff)) j++;
        let pool = 0; for (let k = i; k < j; k++) pool += byPlace[k + 1] || 0;
        if (pool && j - i > 1 && manual && ranked.slice(i, j).every(x => x.done)) unsettled.push({ key: game + '|' + scope, label, place: i + 1, ids: ranked.slice(i, j).map(rowKey), members: ranked.slice(i, j).map(x => (game === 'team' ? x.ids : [x.id])), amount: money2(pool) });
        if (pool) for (let k = i; k < j; k++) {
          const share = money2(pool / (j - i)), ids = game === 'team' ? ranked[k].ids : [ranked[k].id];
          ids.forEach(id => add(id, share / ids.length));
          rows.push({ place: (j - i > 1 ? 'T' : '') + (i + 1), ids, team: game === 'team' ? ranked[k].n : null, diff: ranked[k].diff, amount: share, tb: j - i > 1 ? null : ranked[k].tb || null });
        }
        i = j;
      }
      const paid = rows.reduce((a, r) => a + r.amount, 0), total = Object.values(byPlace).reduce((a, v) => a + v, 0);
      if (total - paid > 0.005) unclaimed = money2(unclaimed + total - paid);
      groups.push({ game, scope, label, total: money2(total), rows });
    }
    const byPlayer = {};
    players.forEach(p => { const paidIn = money2(buy + (inG(p.id) ? gb : 0) + (inN(p.id) ? nb : 0)); byPlayer[p.id] = { paid: paidIn, won: won[p.id] || 0, net: money2((won[p.id] || 0) - paidIn) }; });
    const potUse = Object.keys(pots).map(k => ({ pot: k, size: pots[k], allocated: allocated[k] })).filter(x => x.size || x.allocated);
    return { pots, groups, byPlayer, unclaimed, potUse, unsettled };
  }

  const api = { RESULTS, DEFAULT_POINTS, DEFAULT_GAMES, QUOTA_BASE, HOLES, MIN, MAX, MAX_ROUNDS, TEE_LIMITS, GAME_NAMES, SKIN_MODES, result, normalize, points, fmt, teeProblem, courseHandicap, quota,
    playingHandicap, strokesOn, holesProblem, standings, round1, gamesNorm, skinsChoice, inSkins, cardsOf, roundsOf, eventResults, payouts, money2,
    TIEBREAKS, tiebreakOf, usesManual, rankRows };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Cockfight = api;
})(typeof window !== 'undefined' ? window : this);
