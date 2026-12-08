/* Scoring engine for every side game.
   Each game reads the round through a small context object and returns
   { net: [$ per player], log: [lines], hole: {holeIndex: 'what happened'}, extra }.
   Money is always zero-sum: what one player wins, the others lose. */
(function (root) {
  'use strict';

  // The three ways to split four players into two teams.
  const PAIRINGS = [[[0, 1], [2, 3]], [[0, 2], [1, 3]], [[0, 3], [1, 2]]];

  const zeros = n => Array(n).fill(0);
  const sum = a => a.reduce((x, y) => x + y, 0);
  const plural = (k, w) => k + ' ' + w + (k === 1 ? '' : 's');

  // Handicap strokes for player i on hole h, played off the lowest handicap in the group.
  function strokes(st, i, h) {
    const hc = st.players.map(p => +p.hcp || 0);
    const lo = Math.min(...hc);
    const d = Math.round((hc[i] - lo) * (st.allow ?? 100) / 100);
    if (d <= 0) return 0;
    return Math.floor(d / 18) + (st.course.si[h] <= d % 18 ? 1 : 0);
  }

  function makeCtx(st) {
    const n = st.players.length;
    const ctx = {
      st, n,
      par: st.course.par,
      name: i => (st.players[i] && st.players[i].name) || 'Player ' + (i + 1),
      gross: (i, h) => st.scores[i][h],
      strokes: (i, h) => strokes(st, i, h),
      sc: (i, h, net) => st.scores[i][h] - (net ? strokes(st, i, h) : 0),
      done: h => st.scores.length > 0 && st.scores.every(r => r[h] != null),
      teams: () => PAIRINGS[st.pairing || 0],
      teamName: t => t.map(i => ctx.name(i)).join(' & '),
      holeIn: (game, h) => (st.holeIn[game] || {})[h],
      all: () => Array.from({ length: n }, (_, i) => i)
    };
    return ctx;
  }

  // Pay `amt` to every member of side W from every member of side L, one-on-one.
  function payTeams(net, W, L, amt) {
    W.forEach(i => { net[i] += amt; });
    L.forEach(i => { net[i] -= amt; });
  }

  const money = v => '$' + (Math.round(v * 100) / 100).toFixed(Math.abs(v) % 1 ? 2 : 0);

  /* ---------------- Skins ---------------- */
  const skins = {
    id: 'skins', name: 'Skins',
    blurb: 'Lowest score on a hole wins the skin. Ties carry over and the next hole is worth more.',
    players: { min: 2, max: 6 },
    opts: [
      { k: 'mode', t: 'select', l: 'Payout', d: 'each', c: [['each', 'Everyone pays the winner per skin'], ['pot', 'Buy-in pot, split by skins won']] },
      { k: 'stake', t: 'money', l: o => o.mode === 'pot' ? 'Buy-in per player' : 'Per skin, from each player', d: 2 },
      { k: 'carry', t: 'bool', l: 'Ties carry over', d: true },
      { k: 'net', t: 'bool', l: 'Use handicaps', d: false }
    ],
    compute(c, o) {
      const net = zeros(c.n), log = [], hole = {}, won = zeros(c.n), skinHoles = {};
      let carry = 1, total = 0;
      const wins = [];
      for (let h = 0; h < 18; h++) {
        if (!c.done(h)) break;
        const s = c.all().map(i => c.sc(i, h, o.net)), lo = Math.min(...s);
        const w = c.all().filter(i => s[i] === lo);
        if (w.length === 1) {
          wins.push([h, w[0], carry]); won[w[0]] += carry; total += carry; skinHoles[h] = w[0];
          hole[h] = c.name(w[0]) + ' wins ' + (carry > 1 ? carry + ' skins' : 'the skin');
          carry = 1;
        } else {
          hole[h] = o.carry ? 'Tied, ' + (carry + 1) + ' skins on the next hole' : 'Tied, skin is dead';
          carry = o.carry ? carry + 1 : 1;
        }
      }
      if (o.mode === 'pot') {
        if (total) won.forEach((k, i) => { net[i] = o.stake * c.n * k / total - o.stake; });
      } else {
        wins.forEach(([, w, k]) => c.all().forEach(i => { net[i] += i === w ? k * o.stake * (c.n - 1) : -k * o.stake; }));
      }
      wins.forEach(([h, w, k]) => log.push(c.name(w) + ' won ' + plural(k, 'skin') + ' on hole ' + (h + 1)));
      if (o.mode === 'pot') log.push('Pot ' + money(o.stake * c.n) + (total ? ', ' + money(o.stake * c.n / total) + ' per skin so far' : ', no skins won yet'));
      if (carry > 1) log.push(plural(carry - 1, 'skin') + ' carrying over');
      return { net, log, hole, extra: { skinHoles } };
    }
  };

  /* ---------------- Nassau ---------------- */
  const nassau = {
    id: 'nassau', name: 'Nassau',
    blurb: 'Three bets in one: front nine, back nine and the full 18.',
    players: { min: 2, max: 6 },
    req: (n, o) => o.fmt === 'teams' && n !== 4 ? 'Team Nassau needs exactly 4 players' : '',
    opts: [
      { k: 'fmt', t: 'select', l: 'Format', d: 'solo', c: [['solo', 'Everyone plays everyone'], ['teams', '2 vs 2, best ball']] },
      { k: 'scoring', t: 'select', l: 'Scoring', d: 'match', c: [['match', 'Match play (most holes won)'], ['stroke', 'Stroke play (lowest total)']] },
      { k: 'front', t: 'money', l: 'Front 9 bet', d: 5 },
      { k: 'back', t: 'money', l: 'Back 9 bet', d: 5 },
      { k: 'overall', t: 'money', l: 'Overall bet', d: 5 },
      { k: 'press', t: 'bool', l: 'Auto-press when 2 down (nines only)', d: false, show: o => o.scoring === 'match' },
      { k: 'net', t: 'bool', l: 'Use handicaps', d: false }
    ],
    compute(c, o) {
      const net = zeros(c.n), log = [], hole = {};
      const sides = [];
      if (o.fmt === 'teams') { const [A, B] = c.teams(); sides.push([A, B]); }
      else for (let a = 0; a < c.n; a++) for (let b = a + 1; b < c.n; b++) sides.push([[a], [b]]);
      const segs = [['Front 9', 0, 9, o.front], ['Back 9', 9, 18, o.back], ['Overall', 0, 18, o.overall]];
      const best = (S, h) => Math.min(...S.map(i => c.sc(i, h, o.net)));
      for (const [A, B] of sides) {
        const an = c.teamName(A), bn = c.teamName(B);
        for (const [sn, s, e, stake] of segs) {
          let complete = true, thru = 0;
          if (o.scoring === 'stroke') {
            let ta = 0, tb = 0;
            for (let h = s; h < e; h++) { if (!c.done(h)) { complete = false; continue; } thru++; ta += best(A, h); tb += best(B, h); }
            if (!thru) continue;
            if (complete) {
              if (ta !== tb) { const [W, L] = ta < tb ? [A, B] : [B, A]; payTeams(net, W, L, stake); log.push(sn + ': ' + c.teamName(W) + ' beat ' + c.teamName(L) + ' by ' + plural(Math.abs(ta - tb), 'stroke')); }
              else log.push(sn + ': ' + an + ' and ' + bn + ' tied');
            } else log.push(sn + ' (live): ' + (ta === tb ? an + ' and ' + bn + ' level' : (ta < tb ? an : bn) + ' ahead by ' + Math.abs(ta - tb)) + ' through ' + thru);
            continue;
          }
          const bets = [{ start: s, up: 0 }];
          for (let h = s; h < e; h++) {
            if (!c.done(h)) { complete = false; continue; }
            thru++;
            const x = best(A, h), y = best(B, h), r = x < y ? 1 : x > y ? -1 : 0;
            bets.forEach(b => { if (b.start <= h) b.up += r; });
            const last = bets[bets.length - 1];
            if (o.press && sn !== 'Overall' && Math.abs(last.up) >= 2 && h < e - 1) bets.push({ start: h + 1, up: 0 });
          }
          if (!thru) continue;
          bets.forEach((b, k) => {
            const label = sn + (k ? ' press ' + k + ' (from hole ' + (b.start + 1) + ')' : '');
            if (complete) {
              if (b.up) { const [W, L] = b.up > 0 ? [A, B] : [B, A]; payTeams(net, W, L, stake); log.push(label + ': ' + c.teamName(W) + ' won ' + Math.abs(b.up) + ' up vs ' + c.teamName(L)); }
              else log.push(label + ': ' + an + ' and ' + bn + ' halved');
            } else if (k === 0 || b.start <= 17) {
              log.push(label + ' (live): ' + (b.up ? (b.up > 0 ? an : bn) + ' ' + Math.abs(b.up) + ' up' : an + ' and ' + bn + ' all square') + ' through ' + thru);
            }
          });
        }
      }
      return { net, log, hole };
    }
  };

  /* ---------------- Wolf ---------------- */
  const wolf = {
    id: 'wolf', name: 'Wolf',
    blurb: 'The wolf rotates each hole and picks a partner after seeing tee shots, or goes it alone for more.',
    players: { min: 4, max: 4 },
    opts: [
      { k: 'stake', t: 'money', l: 'Per hole, per player', d: 2 },
      { k: 'lone', t: 'num', l: 'Lone wolf multiplier', d: 2 },
      { k: 'blind', t: 'num', l: 'Blind wolf multiplier (called before anyone tees off)', d: 3 },
      { k: 'ties', t: 'select', l: 'Tied hole', d: 'push', c: [['push', 'Nobody wins'], ['carry', 'Value carries to the next hole']] },
      { k: 'last', t: 'bool', l: 'Player in last place is the wolf on 17 and 18', d: true },
      { k: 'net', t: 'bool', l: 'Use handicaps', d: false }
    ],
    hole: 'wolf',
    compute(c, o) {
      const net = zeros(c.n), log = [], hole = {}, wolves = [];
      let carry = 1, h = 0;
      const pickWolf = h => {
        if (o.last && h >= 16) { const lo = Math.min(...net); return c.all().find(i => net[i] === lo && i === h % 4) ?? c.all().find(i => net[i] === lo); }
        return h % 4;
      };
      for (; h < 18; h++) {
        if (!c.done(h)) break;
        const w = pickWolf(h); wolves[h] = w;
        const ch = c.holeIn('wolf', h);
        if (!ch) { hole[h] = 'Choose ' + c.name(w) + '’s partner'; continue; }
        const lone = ch === 'lone' || ch === 'blind';
        const W = lone ? [w] : [w, +ch];
        const O = c.all().filter(i => !W.includes(i));
        const bw = Math.min(...W.map(i => c.sc(i, h, o.net))), bo = Math.min(...O.map(i => c.sc(i, h, o.net)));
        const who = lone ? (ch === 'blind' ? 'Blind wolf ' : 'Lone wolf ') + c.name(w) : c.teamName(W);
        if (bw === bo) { hole[h] = who + ' halved' + (o.ties === 'carry' ? ', next hole worth ' + (carry + 1) + 'x' : ''); if (o.ties === 'carry') carry++; continue; }
        const mult = ch === 'blind' ? o.blind : ch === 'lone' ? o.lone : 1;
        const v = o.stake * mult * carry; carry = 1;
        const win = bw < bo;
        if (lone) { net[w] += (win ? 3 : -3) * v; O.forEach(i => { net[i] += win ? -v : v; }); }
        else payTeams(net, win ? W : O, win ? O : W, v);
        hole[h] = who + (win ? ' won' : ' lost') + (lone ? ' (' + mult + 'x)' : '');
        log.push('Hole ' + (h + 1) + ': ' + hole[h]);
      }
      for (; h < 18; h++) wolves[h] = pickWolf(h);
      return { net, log, hole, extra: { wolves } };
    }
  };

  /* ---------------- Nines (5-3-1) ---------------- */
  const nines = {
    id: 'nines', name: 'Nines',
    blurb: 'Three players split 9 points every hole: 5 for low, 3 for middle, 1 for high.',
    players: { min: 3, max: 3 },
    opts: [
      { k: 'stake', t: 'money', l: 'Per point', d: 1 },
      { k: 'sweep', t: 'bool', l: 'Outright birdie takes all 9 points', d: false },
      { k: 'net', t: 'bool', l: 'Use handicaps', d: false }
    ],
    compute(c, o) {
      const pts = zeros(3), log = [], hole = {};
      let holes = 0;
      for (let h = 0; h < 18; h++) {
        if (!c.done(h)) continue;
        holes++;
        const s = [0, 1, 2].map(i => c.sc(i, h, o.net));
        const lo = Math.min(...s), hi = Math.max(...s);
        const nLo = s.filter(x => x === lo).length, nHi = s.filter(x => x === hi).length;
        let p;
        if (nLo === 3) p = [3, 3, 3];
        else if (nLo === 2) p = s.map(x => x === lo ? 4 : 1);
        else if (nHi === 2) p = s.map(x => x === lo ? 5 : 2);
        else p = s.map(x => x === lo ? 5 : x === hi ? 1 : 3);
        const wi = s.indexOf(lo);
        if (o.sweep && nLo === 1 && c.gross(wi, h) < c.par[h]) p = s.map((_, i) => i === wi ? 9 : 0);
        p.forEach((v, i) => { pts[i] += v; });
        hole[h] = [0, 1, 2].map(i => c.name(i) + ' ' + p[i]).join(', ');
      }
      const net = pts.map(v => o.stake * (v - 3 * holes));
      if (holes) log.push('Points: ' + [0, 1, 2].map(i => c.name(i) + ' ' + pts[i]).join(', ') + ' after ' + plural(holes, 'hole') + ' (par is ' + 3 * holes + ')');
      return { net, log, hole };
    }
  };

  /* ---------------- Vegas ---------------- */
  const vegas = {
    id: 'vegas', name: 'Vegas',
    blurb: 'Each team puts its two scores together as one number, low digit first. Pay the difference.',
    players: { min: 4, max: 4 }, teams: true,
    opts: [
      { k: 'stake', t: 'money', l: 'Per point', d: 0.25 },
      { k: 'flip', t: 'bool', l: 'Birdie flips the other team’s number', d: true },
      { k: 'big', t: 'bool', l: 'A score of 10 or more goes first', d: true },
      { k: 'net', t: 'bool', l: 'Use handicaps', d: false }
    ],
    compute(c, o) {
      const net = zeros(4), log = [], hole = {};
      const [A, B] = c.teams();
      let pts = 0;
      const num = (T, h, flipped) => {
        const s = T.map(i => c.sc(i, h, o.net)), lo = Math.min(...s), hi = Math.max(...s);
        return +(flipped || (o.big && hi >= 10) ? '' + hi + lo : '' + lo + hi);
      };
      const birdie = (T, h) => T.some(i => c.gross(i, h) < c.par[h]);
      for (let h = 0; h < 18; h++) {
        if (!c.done(h)) continue;
        const ba = o.flip && birdie(A, h), bb = o.flip && birdie(B, h);
        const na = num(A, h, bb && !ba), nb = num(B, h, ba && !bb);
        pts += nb - na;
        hole[h] = na + ' vs ' + nb + (na === nb ? ', even' : ', ' + (na < nb ? c.teamName(A) : c.teamName(B)) + ' +' + Math.abs(nb - na)) + ((ba && !bb) || (bb && !ba) ? ' (birdie flip)' : '');
      }
      if (pts) payTeams(net, pts > 0 ? A : B, pts > 0 ? B : A, Math.abs(pts) * o.stake);
      log.push(c.teamName(A) + ' vs ' + c.teamName(B) + ': ' + (pts ? (pts > 0 ? c.teamName(A) : c.teamName(B)) + ' up ' + plural(Math.abs(pts), 'point') : 'all even'));
      return { net, log, hole };
    }
  };

  /* ---------------- Scotch (5-point) ---------------- */
  const scotch = {
    id: 'scotch', name: 'Scotch',
    blurb: 'Two-man teams play for points each hole: low ball, low team total and closest to the pin.',
    players: { min: 4, max: 4 }, teams: true,
    opts: [
      { k: 'stake', t: 'money', l: 'Per point', d: 1 },
      { k: 'lowBall', t: 'num', l: 'Points for low ball', d: 2 },
      { k: 'lowTotal', t: 'num', l: 'Points for low team total', d: 2 },
      { k: 'prox', t: 'num', l: 'Points for closest to the pin', d: 1 },
      { k: 'birdie', t: 'bool', l: 'Each birdie is worth 1 point', d: true },
      { k: 'sweep', t: 'bool', l: 'Winning every point on a hole doubles it', d: true },
      { k: 'net', t: 'bool', l: 'Use handicaps', d: false }
    ],
    hole: 'scotch',
    compute(c, o) {
      const net = zeros(4), log = [], hole = {};
      const [A, B] = c.teams();
      let diff = 0;
      for (let h = 0; h < 18; h++) {
        if (!c.done(h)) continue;
        const sa = A.map(i => c.sc(i, h, o.net)), sb = B.map(i => c.sc(i, h, o.net));
        let pa = 0, pb = 0, avail = 0;
        const give = (x, y, p) => { avail += p; if (x < y) pa += p; else if (y < x) pb += p; };
        give(Math.min(...sa), Math.min(...sb), o.lowBall);
        give(sum(sa), sum(sb), o.lowTotal);
        const px = c.holeIn('scotch', h);
        if (px) { avail += o.prox; if (px === 'A') pa += o.prox; else pb += o.prox; }
        if (o.birdie) { A.forEach(i => { if (c.gross(i, h) < c.par[h]) pa++; }); B.forEach(i => { if (c.gross(i, h) < c.par[h]) pb++; }); }
        let swept = '';
        if (o.sweep && avail && (pa >= avail && !pb)) { pa *= 2; swept = ' (sweep)'; }
        if (o.sweep && avail && (pb >= avail && !pa)) { pb *= 2; swept = ' (sweep)'; }
        diff += pa - pb;
        hole[h] = c.teamName(A) + ' ' + pa + ', ' + c.teamName(B) + ' ' + pb + swept + (px ? '' : ' (no closest-to-pin entered)');
      }
      if (diff) payTeams(net, diff > 0 ? A : B, diff > 0 ? B : A, Math.abs(diff) * o.stake);
      log.push(c.teamName(A) + ' vs ' + c.teamName(B) + ': ' + (diff ? (diff > 0 ? c.teamName(A) : c.teamName(B)) + ' up ' + plural(Math.abs(diff), 'point') : 'all even'));
      return { net, log, hole };
    }
  };

  /* ---------------- Birdies ---------------- */
  const birdies = {
    id: 'birdies', name: 'Birdies',
    blurb: 'Everyone pays the player who makes a birdie. Eagles pay more.',
    players: { min: 2, max: 6 },
    opts: [
      { k: 'stake', t: 'money', l: 'Per birdie, from each player', d: 1 },
      { k: 'eagle', t: 'num', l: 'An eagle counts as this many birdies', d: 2 }
    ],
    compute(c, o) {
      const net = zeros(c.n), log = [], hole = {};
      for (let h = 0; h < 18; h++) {
        if (!c.done(h)) continue;
        const got = [];
        c.all().forEach(i => {
          const d = c.par[h] - c.gross(i, h);
          if (d < 1) return;
          const units = d === 1 ? 1 : o.eagle * (d - 1);
          c.all().forEach(j => { net[j] += j === i ? units * o.stake * (c.n - 1) : -units * o.stake; });
          got.push(c.name(i) + (d === 1 ? ' birdie' : d === 2 ? ' eagle' : ' albatross'));
          log.push('Hole ' + (h + 1) + ': ' + got[got.length - 1]);
        });
        if (got.length) hole[h] = got.join(', ');
      }
      return { net, log, hole };
    }
  };

  /* ---------------- Left Right Center (rules to confirm) ---------------- */
  const lrc = {
    id: 'lrc', name: 'Left Right Center',
    blurb: 'Coming soon. Tell us how your group plays it and we’ll build it in.',
    players: { min: 2, max: 6 }, pending: true, opts: [],
    compute(c) { return { net: zeros(c.n), log: [], hole: {} }; }
  };

  const GAMES = [skins, nassau, wolf, nines, vegas, scotch, birdies, lrc];

  function defaults(g) { const o = { on: false }; g.opts.forEach(x => { o[x.k] = x.d; }); return o; }

  // Why a game can't run with this group, or '' if it can.
  function blocked(g, n, o) {
    if (g.pending) return 'Rules still to be confirmed';
    if (n < g.players.min || n > g.players.max) {
      return g.players.min === g.players.max ? 'Needs exactly ' + g.players.min + ' players' : 'Needs ' + g.players.min + ' to ' + g.players.max + ' players';
    }
    return g.req ? g.req(n, o) : '';
  }

  function computeAll(st) {
    const c = makeCtx(st), out = {};
    const total = zeros(c.n);
    for (const g of GAMES) {
      const o = Object.assign(defaults(g), st.games[g.id] || {});
      if (!o.on || blocked(g, c.n, o)) continue;
      const r = g.compute(c, o);
      r.net = r.net.map(v => Math.round(v * 100) / 100);
      r.net.forEach((v, i) => { total[i] += v; });
      out[g.id] = r;
    }
    return { games: out, total: total.map(v => Math.round(v * 100) / 100), ctx: c };
  }

  // Fewest payments that square everyone up.
  function settle(net) {
    const cr = [], dr = [], out = [];
    net.forEach((v, i) => { if (v > 0.004) cr.push([i, v]); else if (v < -0.004) dr.push([i, -v]); });
    cr.sort((a, b) => b[1] - a[1]); dr.sort((a, b) => b[1] - a[1]);
    let i = 0, j = 0;
    while (i < dr.length && j < cr.length) {
      const m = Math.min(dr[i][1], cr[j][1]);
      out.push([dr[i][0], cr[j][0], Math.round(m * 100) / 100]);
      dr[i][1] -= m; cr[j][1] -= m;
      if (dr[i][1] < 0.004) i++;
      if (cr[j][1] < 0.004) j++;
    }
    return out;
  }

  const api = { GAMES, PAIRINGS, defaults, blocked, computeAll, settle, strokes, makeCtx };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Games = api;
})(this);
