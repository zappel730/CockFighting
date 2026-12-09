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
  const DEFAULT_GAMES = { team: true, individual: true, skins: { on: false, net: false, carry: true } };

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

    // Skins: lowest score on a hole wins it outright. Net uses each player's playing handicap and the stroke indexes.
    const sk = Object.assign({}, DEFAULT_GAMES.skins, setup && setup.games && setup.games.skins);
    const useNet = sk.net && !holesProblem([], si) && si.length === HOLES;
    const skins = { holes: [], won: {}, carry: 0 };
    let carry = 0;
    for (let h = 0; h < HOLES; h++) {
      const e = P.filter(p => p.strokes[h]).map(p => ({ id: p.id, s: p.strokes[h] - (useNet ? strokesOn(p.ph, Number(si[h])) : 0) }));
      if (!e.length) { skins.holes.push({ hole: h + 1, winner: null, played: false }); continue; }
      const low = Math.min(...e.map(x => x.s)), w = e.filter(x => x.s === low);
      if (w.length === 1) {
        const value = 1 + carry; carry = 0;
        skins.won[w[0].id] = (skins.won[w[0].id] || 0) + value;
        skins.holes.push({ hole: h + 1, winner: w[0].id, score: low, value, played: true });
      } else {
        if (sk.carry) carry++;
        skins.holes.push({ hole: h + 1, winner: null, tied: w.map(x => x.id), score: low, played: true });
      }
    }
    skins.carry = carry; skins.net = useNet;
    return { players: P, byId, individual, team, skins, hasPar };
  }

  const api = { RESULTS, DEFAULT_POINTS, DEFAULT_GAMES, QUOTA_BASE, HOLES, MIN, MAX, TEE_LIMITS, result, normalize, points, fmt, teeProblem, courseHandicap, quota,
    playingHandicap, strokesOn, holesProblem, standings, round1 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Cockfight = api;
})(typeof window !== 'undefined' ? window : this);
