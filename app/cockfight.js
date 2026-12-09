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
    const out = { team: g.team !== false, individual: g.individual !== false, gross: { on: false, carry: true }, net: { on: false, carry: true } };
    if (g.skins && !g.gross && !g.net && g.skins.on) out[g.skins.net ? 'net' : 'gross'] = { on: true, carry: g.skins.carry !== false };
    for (const k of ['gross', 'net']) if (g[k]) out[k] = { on: !!g[k].on, carry: g[k].carry !== false };
    return out;
  }
  const DEFAULT_GAMES = gamesNorm({});
  // Which skins a player is in: 'both', 'gross', 'net' or 'none'. Players the organizer hasn't set are in every skins game.
  const skinsChoice = (setup, id) => ((setup && setup.skinsIn) || {})[id] || 'both';
  const inSkins = (setup, id, type) => { const c = skinsChoice(setup, id); return c === 'both' || c === type; };

  // One skins game for one round: lowest score on a hole wins it outright, ties carry over if the organizer chose that.
  function skinsGame(P, si, net, carry, eligible) {
    const useNet = net && !holesProblem([], si) && si.length === HOLES;
    const out = { holes: [], won: {}, carry: 0, net: !!net, ready: !net || useNet, total: 0 };
    if (!out.ready) return out;
    let c = 0;
    for (let h = 0; h < HOLES; h++) {
      const e = P.filter(p => eligible(p.id) && p.strokes[h]).map(p => ({ id: p.id, s: p.strokes[h] - (useNet ? strokesOn(p.ph, Number(si[h])) : 0) }));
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
      return { id: p.id, name: p.name, ph, quota, strokes, hp, thru, total, diff: quota == null ? null : round1(total - quota * thru / HOLES) };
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
        if (ok && count >= m.length) {
          diff = round1(m.reduce((a, p) => a + p.diff, 0));
          total = m.reduce((a, p) => a + p.total, 0);
        } else if (ok) {
          let d = 0, t = 0;
          for (let h = 0; h < HOLES; h++) {
            const v = m.filter(p => p.hp[h] != null).map(p => ({ adj: p.hp[h] - p.quota / HOLES, raw: p.hp[h] })).sort((a, b) => b.adj - a.adj).slice(0, count);
            v.forEach(x => { d += x.adj; t += x.raw; });
          }
          diff = round1(d); total = t;
        }
        const thru = Math.max(0, ...m.map(p => p.thru));
        return { n: i + 1, ids: m.map(p => p.id), count, quota: ok ? m.reduce((a, p) => a + p.quota, 0) : null, total, diff, thru };
      }).filter(t => t.ids.length);
      team.sort((a, b) => (a.diff == null) - (b.diff == null) || (b.diff || 0) - (a.diff || 0) || a.n - b.n);
    }

    const G = gamesNorm(setup && setup.games);
    const skins = {
      gross: G.gross.on ? skinsGame(P, si, false, G.gross.carry, id => inSkins(setup, id, 'gross')) : null,
      net: G.net.on ? skinsGame(P, si, true, G.net.carry, id => inSkins(setup, id, 'net')) : null
    };
    return { players: P, byId, individual, team, skins, hasPar };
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
      return { id: p.id, name: p.name, quota: q * played, total: rs.reduce((a, x) => a + x.total, 0), thru, rounds: played, diff: round1(rs.reduce((a, x) => a + (x.thru ? x.diff : 0), 0)) };
    }).filter(Boolean).sort((a, b) => b.diff - a.diff || b.thru - a.thru || a.name.localeCompare(b.name));
    const team = rounds[0].team.map(t0 => {
      const ts = rounds.map(x => x.team.find(t => t.n === t0.n)).filter(t => t && t.thru);
      if (!ts.length || ts.some(t => t.diff == null)) return { n: t0.n, ids: t0.ids, count: t0.count, quota: null, total: null, diff: null, thru: 0 };
      return { n: t0.n, ids: t0.ids, count: t0.count, quota: t0.quota == null ? null : t0.quota * ts.length, total: ts.reduce((a, t) => a + t.total, 0),
        diff: round1(ts.reduce((a, t) => a + t.diff, 0)), thru: ts.reduce((a, t) => a + t.thru, 0), rounds: ts.length };
    }).sort((a, b) => (a.diff == null) - (b.diff == null) || (b.diff || 0) - (a.diff || 0) || a.n - b.n);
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
    const groups = [], allocated = { main: 0, gross: 0, net: 0 };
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
        const count = {}; games.forEach(g => Object.entries(g.won).forEach(([id, n]) => { count[id] = (count[id] || 0) + n; }));
        const skins = Object.values(count).reduce((a, n) => a + n, 0);
        if (!skins) unclaimed = money2(unclaimed + total);
        Object.entries(count).sort((a, b) => b[1] - a[1]).forEach(([id, n]) => { const a = money2(total * n / skins); add(id, a); rows.push({ ids: [id], what: n + ' skin' + (n === 1 ? '' : 's'), amount: a }); });
        groups.push({ game, scope, label, total: money2(total), perSkin: skins ? money2(total / skins) : null, rows });
        continue;
      }
      const byPlace = {}; ls.forEach(l => { const pl = Math.max(1, Math.round(Number(l.place) || 1)); byPlace[pl] = (byPlace[pl] || 0) + amountOf(l); });
      const src = scope === 'all' ? results.overall : results.rounds[Number(scope.slice(1)) - 1];
      const ranked = (game === 'team' ? src.team : src.individual).filter(x => x.thru && x.diff != null);
      let i = 0;
      while (i < ranked.length) {
        let j = i; while (j < ranked.length && ranked[j].diff === ranked[i].diff) j++;
        let pool = 0; for (let k = i; k < j; k++) pool += byPlace[k + 1] || 0;
        if (pool) for (let k = i; k < j; k++) {
          const share = money2(pool / (j - i)), ids = game === 'team' ? ranked[k].ids : [ranked[k].id];
          ids.forEach(id => add(id, share / ids.length));
          rows.push({ place: (j - i > 1 ? 'T' : '') + (i + 1), ids, team: game === 'team' ? ranked[k].n : null, diff: ranked[k].diff, amount: share });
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
    return { pots, groups, byPlayer, unclaimed, potUse };
  }

  const api = { RESULTS, DEFAULT_POINTS, DEFAULT_GAMES, QUOTA_BASE, HOLES, MIN, MAX, MAX_ROUNDS, TEE_LIMITS, GAME_NAMES, result, normalize, points, fmt, teeProblem, courseHandicap, quota,
    playingHandicap, strokesOn, holesProblem, standings, round1, gamesNorm, skinsChoice, inSkins, cardsOf, roundsOf, eventResults, payouts, money2 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Cockfight = api;
})(typeof window !== 'undefined' ? window : this);
