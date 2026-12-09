// Run with: node tests/cockfight.test.js
const C = require('../app/cockfight.js');
const assert = require('assert');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); };

t('results relative to par', () => {
  assert.strictEqual(C.result(2, 5), 'albatross');
  assert.strictEqual(C.result(1, 5), 'albatross');   // 4 under still counts as double eagle
  assert.strictEqual(C.result(1, 4), 'albatross');   // ace on a par 4
  assert.strictEqual(C.result(1, 3), 'eagle');       // ace on a par 3
  assert.strictEqual(C.result(3, 4), 'birdie');
  assert.strictEqual(C.result(4, 4), 'par');
  assert.strictEqual(C.result(5, 4), 'bogey');
  assert.strictEqual(C.result(6, 4), 'double');
  assert.strictEqual(C.result(7, 4), 'triple');
  assert.strictEqual(C.result(11, 4), 'triple');
  assert.strictEqual(C.result(null, 4), null);
  assert.strictEqual(C.result('', 4), null);
});
t('default points are standard quota points', () => {
  assert.strictEqual(C.points(4, 4), 2);   // par
  assert.strictEqual(C.points(3, 4), 4);   // birdie
  assert.strictEqual(C.points(5, 4), 1);   // bogey
  assert.strictEqual(C.points(9, 4), 0);
  assert.strictEqual(C.points(2, 5), 16);
  assert.strictEqual(C.points(null, 4), null);
});
t('organizer points', () => {
  const table = { albatross: 10, eagle: 6, birdie: 3, par: 1, bogey: 0, double: -1, triple: -2 };
  assert.strictEqual(C.points(2, 4, table), 6);
  assert.strictEqual(C.points(5, 4, table), 0);
  assert.strictEqual(C.points(8, 5, table), -2);
});
t('bad values fall back and are kept in range', () => {
  const p = C.normalize({ birdie: '3.3', par: 'abc', bogey: '', eagle: 500, double: -99 });
  assert.strictEqual(p.birdie, 3.5);
  assert.strictEqual(p.par, 2);
  assert.strictEqual(p.bogey, 1);
  assert.strictEqual(p.eagle, 50);
  assert.strictEqual(p.double, -50);
  assert.strictEqual(p.albatross, 16);
  assert.deepStrictEqual(C.normalize(null), C.DEFAULT_POINTS);
});
const blue = { id: 'b', name: 'Blue', rating: 72.4, slope: 131, par: 72 };
const white = { id: 'w', name: 'White', rating: 69.8, slope: 124, par: 72 };
t('USGA course handicap', () => {
  // 12.4 x 131/113 + 0.4 = 14.775 -> 15
  assert.strictEqual(C.courseHandicap(12.4, blue), 15);
  // 12.4 x 124/113 - 2.2 = 11.407 -> 11
  assert.strictEqual(C.courseHandicap(12.4, white), 11);
  // scratch from the whites gets strokes back: 0 + (69.8 - 72) = -2.2 -> -2
  assert.strictEqual(C.courseHandicap(0, white), -2);
  // plus 2.0 index from the blues: -2 x 131/113 + 0.4 = -1.92 -> -2
  assert.strictEqual(C.courseHandicap(-2, blue), -2);
  // exactly .5 rounds up: 10 x 113/113 + 0.5 = 10.5 -> 11
  assert.strictEqual(C.courseHandicap(10, { name: 'X', rating: 72.5, slope: 113, par: 72 }), 11);
  assert.strictEqual(C.courseHandicap('', blue), null);
  assert.strictEqual(C.courseHandicap(10, null), null);
});
t('quota is 36 minus course handicap', () => {
  assert.strictEqual(C.quota(12.4, blue), 21);
  assert.strictEqual(C.quota(12.4, white), 25);
  assert.strictEqual(C.quota(0, white), 38);
  assert.strictEqual(C.quota(null, blue), null);
});
t('tee checks', () => {
  assert.strictEqual(C.teeProblem(blue), null);
  assert.strictEqual(C.teeProblem({ name: '', rating: 70, slope: 120, par: 72 }), 'name');
  assert.strictEqual(C.teeProblem({ name: 'Red', rating: 70, slope: 200, par: 72 }), 'slope');
  assert.strictEqual(C.teeProblem({ name: 'Red', rating: '', slope: 120, par: 72 }), 'rating');
});
const PAR = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5];   // 72
const SI = [7, 3, 17, 1, 11, 9, 15, 5, 13, 8, 2, 18, 4, 12, 10, 16, 6, 14];
const allPar = () => PAR.slice();
t('handicap allowance', () => {
  assert.strictEqual(C.playingHandicap(15, 100), 15);
  assert.strictEqual(C.playingHandicap(15, 90), 14);    // 13.5 rounds up
  assert.strictEqual(C.playingHandicap(15, 85), 13);    // 12.75
  assert.strictEqual(C.playingHandicap(-2, 90), -2);    // -1.8
  assert.strictEqual(C.playingHandicap(null, 90), null);
});
t('strokes per hole', () => {
  assert.strictEqual(C.strokesOn(1, 1), 1); assert.strictEqual(C.strokesOn(1, 2), 0);
  assert.strictEqual(C.strokesOn(20, 2), 2); assert.strictEqual(C.strokesOn(20, 3), 1);
  assert.strictEqual(C.strokesOn(-1, 18), -1); assert.strictEqual(C.strokesOn(-1, 17), 0);
});
t('hole checks', () => {
  assert.strictEqual(C.holesProblem(PAR, SI), null);
  assert.strictEqual(C.holesProblem([], []), null);
  assert.strictEqual(C.holesProblem(PAR.slice(0, 17), []), 'par');
  assert.strictEqual(C.holesProblem(PAR, SI.map(v => (v === 18 ? 1 : v))), 'si');
});
t('individual quota: pars for 18 holes', () => {
  const r = C.standings({ par: PAR }, [{ id: 'a', name: 'A', ch: 10, strokes: allPar() }], null);
  const a = r.byId.a;
  assert.strictEqual(a.quota, 26); assert.strictEqual(a.total, 36); assert.strictEqual(a.diff, 10); assert.strictEqual(a.thru, 18);
});
t('in progress is measured against quota pace', () => {
  const r = C.standings({ par: PAR }, [{ id: 'a', name: 'A', ch: 18, strokes: PAR.slice(0, 9).map(p => p + 1) }], null);
  // 9 bogeys = 9 points; quota 18 -> 9 holes of pace = 9 -> even
  assert.strictEqual(r.byId.a.diff, 0); assert.strictEqual(r.byId.a.thru, 9);
});
t('allowance changes quota', () => {
  const r = C.standings({ par: PAR, allowance: 80 }, [{ id: 'a', name: 'A', ch: 20, strokes: [] }], null);
  assert.strictEqual(r.byId.a.quota, 20);
});
t('teams: combined vs better ball', () => {
  // A: ch 0 (quota 36) pars every hole = 36 -> 0.   B: ch 18 (quota 18), bogeys = 18 -> 0
  // C: ch 18 (quota 18): birdie on hole 1 then bogeys = 4 + 17 = 21 -> +3
  const bogeys = PAR.map(p => p + 1), cCard = bogeys.slice(); cCard[0] = PAR[0] - 1;
  const ps = [{ id: 'a', name: 'A', ch: 0, strokes: allPar() }, { id: 'b', name: 'B', ch: 18, strokes: bogeys }, { id: 'c', name: 'C', ch: 18, strokes: cCard }];
  const comb = C.standings({ par: PAR }, ps, { list: [['a', 'b', 'c']], mode: 'combined' });
  assert.strictEqual(comb.team[0].diff, 3); assert.strictEqual(comb.team[0].quota, 72);
  // best 1 of 3 per hole: everyone is at 0 against their per-hole quota (A: 2-2, B and C: 1-1) except
  // C's birdie on hole 1 (4 - 1 = +3), so the best ball is +3 on hole 1 and 0 elsewhere
  const best1 = C.standings({ par: PAR }, ps, { list: [['a', 'b', 'c']], mode: 'best', count: 1 });
  assert.strictEqual(best1.team[0].diff, 3); assert.strictEqual(best1.team[0].count, 1);
  // best 2 of 3: hole 1 = +3 and 0, other holes 0 and 0
  const best2 = C.standings({ par: PAR }, ps, { list: [['a', 'b', 'c']], mode: 'best', count: 2 });
  assert.strictEqual(best2.team[0].diff, 3);
  // B's hole 2 double bogey (0 points, -1 against quota pace) doesn't count in best 2 but does in combined
  ps[1].strokes = bogeys.slice(); ps[1].strokes[1] = PAR[1] + 2;
  assert.strictEqual(C.standings({ par: PAR }, ps, { list: [['a', 'b', 'c']], mode: 'best', count: 2 }).team[0].diff, 3);
  assert.strictEqual(C.standings({ par: PAR }, ps, { list: [['a', 'b', 'c']], mode: 'combined' }).team[0].diff, 2);
});
t('teams are ranked best first', () => {
  const ps = [{ id: 'a', name: 'A', ch: 10, strokes: allPar() }, { id: 'b', name: 'B', ch: 0, strokes: allPar() }];
  const r = C.standings({ par: PAR }, ps, { list: [['b'], ['a']], mode: 'combined' });
  assert.deepStrictEqual(r.team.map(x => x.n), [2, 1]);
});
t('skins: gross, carry-over', () => {
  const ps = [{ id: 'a', name: 'A', ch: 0, strokes: [4, 4, 3] }, { id: 'b', name: 'B', ch: 0, strokes: [4, 3, 2] }];
  const r = C.standings({ par: PAR, games: { skins: { on: true, carry: true } } }, ps, null);
  // hole 1 tie carries, hole 2 B wins 2, hole 3 B wins 1
  assert.deepStrictEqual(r.skins.gross.won, { b: 3 }); assert.strictEqual(r.skins.net, null);
  const nc = C.standings({ par: PAR, games: { skins: { on: true, carry: false } } }, ps, null);
  assert.deepStrictEqual(nc.skins.gross.won, { b: 2 });
});
t('skins: net uses stroke index', () => {
  // hole 4 is SI 1: B (course hcp 1) gets a stroke, so B's 5 beats A's 5 net
  const s = n => { const a = Array(18).fill(null); a[3] = n; return a; };
  const ps = [{ id: 'a', name: 'A', ch: 0, strokes: s(5) }, { id: 'b', name: 'B', ch: 1, strokes: s(5) }];
  assert.deepStrictEqual(C.standings({ par: PAR, si: SI, games: { skins: { on: true, net: true } } }, ps, null).skins.net.won, { b: 1 });
  assert.deepStrictEqual(C.standings({ par: PAR, si: SI, games: { skins: { on: true, net: false } } }, ps, null).skins.gross.won, {});
  // both games at once, with B left out of gross skins
  const both = C.standings({ par: PAR, si: SI, games: { gross: { on: true }, net: { on: true } }, skinsIn: { b: 'net' } }, ps, null);
  assert.deepStrictEqual(both.skins.gross.won, { a: 1 }); assert.deepStrictEqual(both.skins.net.won, { b: 1 });
  const none = C.standings({ par: PAR, si: SI, games: { gross: { on: true }, net: { on: true } }, skinsIn: { b: 'none' } }, ps, null);
  assert.deepStrictEqual(none.skins.net.won, { a: 1 });
});
t('two rounds: each round and overall', () => {
  const bog = PAR.map(p => p + 1);
  const ps = [{ id: 'a', name: 'A', ch: 0, cards: [allPar(), bog] }, { id: 'b', name: 'B', ch: 18, cards: [bog, []] }];
  const r = C.eventResults({ par: PAR, rounds: 2 }, ps, { list: [['a'], ['b']], mode: 'combined' });
  assert.strictEqual(r.R, 2);
  assert.strictEqual(r.rounds[0].byId.a.diff, 0); assert.strictEqual(r.rounds[1].byId.a.diff, -18);
  const a = r.overall.individual.find(x => x.id === 'a'), b = r.overall.individual.find(x => x.id === 'b');
  assert.strictEqual(a.diff, -18); assert.strictEqual(a.quota, 72); assert.strictEqual(a.total, 54); assert.strictEqual(a.thru, 36);
  assert.strictEqual(b.diff, 0); assert.strictEqual(b.quota, 18);       // B hasn't started round 2
  assert.deepStrictEqual(r.overall.individual.map(x => x.id), ['b', 'a']);
  assert.deepStrictEqual(r.overall.team.map(t => [t.n, t.diff]), [[2, 0], [1, -18]]);
});
t('payouts: pots, places, ties, teams and skins', () => {
  // 4 players, $20 buy-in = $80 pot. Individual: 1st 50%, 2nd $20. Team 1st 25%. Gross skins $10 buy-in for 3 players.
  const bog = PAR.map(p => p + 1), cardB = allPar(); cardB[0] = 3;
  const ps = [{ id: 'a', name: 'A', ch: 0, cards: [allPar()] }, { id: 'b', name: 'B', ch: 0, cards: [cardB] },
    { id: 'c', name: 'C', ch: 0, cards: [allPar()] }, { id: 'd', name: 'D', ch: 18, cards: [bog] }];
  const setup = { par: PAR, games: { gross: { on: true } }, skinsIn: { d: 'none' },
    money: { buyin: 20, grossBuyin: 10, lines: [
      { game: 'individual', scope: 'r1', place: 1, unit: '%', value: 50 }, { game: 'individual', scope: 'r1', place: 2, unit: '$', value: 20 },
      { game: 'team', scope: 'r1', place: 1, unit: '%', value: 25 }, { game: 'gross', scope: 'r1', unit: '%', value: 100 }] } };
  const teams = { list: [['a', 'b'], ['c', 'd']], mode: 'combined' };
  const res = C.eventResults(setup, ps, teams), pay = C.payouts(setup, ps, res);
  assert.deepStrictEqual(pay.pots, { main: 80, gross: 30, net: 0 });
  // individual: B +2, then A, C, D all even (tied 2nd): the $20 for 2nd is split three ways
  const ind = pay.groups.find(g => g.game === 'individual');
  assert.deepStrictEqual(ind.rows.map(r => [r.place, r.ids[0], r.amount]), [['1', 'b', 40], ['T2', 'a', 6.67], ['T2', 'c', 6.67], ['T2', 'd', 6.67]]);
  // team 1 (A+B, +2) wins $20, $10 each
  assert.deepStrictEqual(pay.groups.find(g => g.game === 'team').rows.map(r => [r.team, r.amount]), [[1, 20]]);
  // gross skins: B's birdie on 1 wins the only skin, worth the whole $30 pot
  assert.deepStrictEqual(pay.groups.find(g => g.game === 'gross').rows.map(r => [r.ids[0], r.amount]), [['b', 30]]);
  assert.deepStrictEqual(pay.byPlayer.b, { paid: 30, won: 80, net: 50 });
  assert.deepStrictEqual(pay.byPlayer.d, { paid: 20, won: 6.67, net: -13.33 });
  assert.deepStrictEqual(pay.byPlayer.a, { paid: 30, won: 16.67, net: -13.33 });
  assert.deepStrictEqual(pay.potUse.find(p => p.pot === 'main'), { pot: 'main', size: 80, allocated: 80 });
  // nobody playing yet: the money is unclaimed, nobody wins
  const empty = ps.map(p => ({ id: p.id, name: p.name, ch: p.ch, cards: [[]] }));
  const p0 = C.payouts(setup, empty, C.eventResults(setup, empty, teams));
  assert.strictEqual(p0.unclaimed, 110); assert.strictEqual(p0.byPlayer.b.won, 0);
});
t('payouts: overall lines only with more than one round', () => {
  const ps = [{ id: 'a', name: 'A', ch: 0, cards: [allPar(), allPar()] }];
  const setup = { par: PAR, rounds: 2, money: { buyin: 10, lines: [{ game: 'individual', scope: 'all', place: 1, unit: '%', value: 100 }] } };
  assert.strictEqual(C.payouts(setup, ps, C.eventResults(setup, ps, null)).byPlayer.a.won, 10);
  const one = Object.assign({}, setup, { rounds: 1 });
  assert.strictEqual(C.payouts(one, ps, C.eventResults(one, ps, null)).groups.length, 0);
});

// Three players all at +1: A birdies 1 and bogeys 18, B bogeys 1 and birdies 18, C (2 handicap) bogeys hole 1.
function tieField() {
  const a = allPar(); a[0] -= 1; a[17] += 1;
  const b = allPar(); b[0] += 1; b[17] -= 1;
  const c = allPar(); c[0] += 1;
  return [{ id: 'a', name: 'A', ch: 0, cards: [a] }, { id: 'b', name: 'B', ch: 0, cards: [b] }, { id: 'c', name: 'C', ch: 2, cards: [c] }];
}
const places = rows => rows.map(x => (x.tie ? 'T' : '') + x.pos + x.id).join(' ');
t('tiebreak: split keeps everyone tied', () => {
  const r = C.eventResults({ par: PAR }, tieField(), null);
  assert.deepStrictEqual(r.rounds[0].individual.map(x => x.diff), [1, 1, 1]);
  assert.strictEqual(places(r.rounds[0].individual), 'T1a T1b T1c');
});
t('tiebreak: matching cards, back 9 then back 6', () => {
  const r = C.eventResults({ par: PAR, tiebreak: { method: 'cards' } }, tieField(), null);
  assert.strictEqual(places(r.rounds[0].individual), '1b 2c 3a');   // B and C tie on the back 9, B wins the back 6
  assert.strictEqual(r.rounds[0].individual[0].tb, 'matching cards');
});
t('tiebreak: handicap, then the organizer', () => {
  let r = C.eventResults({ par: PAR, tiebreak: { method: 'lowhc' } }, tieField(), null);
  assert.strictEqual(places(r.rounds[0].individual), 'T1a T1b 3c');
  r = C.eventResults({ par: PAR, tiebreak: { method: 'highhc' } }, tieField(), null);
  assert.strictEqual(places(r.rounds[0].individual).split(' ')[0], '1c');
  r = C.eventResults({ par: PAR, tiebreak: { method: 'lowhc', then: 'manual' }, tieOrder: { 'individual|r1': ['b'] } }, tieField(), null);
  assert.strictEqual(places(r.rounds[0].individual), '1b 2a 3c');
  assert.strictEqual(r.rounds[0].individual[0].tb, 'organizer’s call');
});
t('tiebreak: hardest holes uses stroke index', () => {
  const si = PAR.map((_, i) => i + 1); si[0] = 18; si[17] = 1;   // the 18th is the hardest hole
  const r = C.eventResults({ par: PAR, si, tiebreak: { method: 'hardest' } }, tieField(), null);
  assert.strictEqual(r.rounds[0].individual[0].id, 'b');
});
t('tiebreak: only once everyone tied has finished', () => {
  const rows = () => [{ id: 'a', thru: 17, diff: 1, ph: 5, done: false }, { id: 'b', thru: 18, diff: 1, ph: 9, done: true }];
  assert.strictEqual(places(C.rankRows(rows(), { tiebreak: { method: 'lowhc' } }, 'individual|r1')), 'T1a T1b');
  const done = rows(); done[0].done = true; done[0].thru = 18;
  assert.strictEqual(places(C.rankRows(done, { tiebreak: { method: 'highhc' } }, 'individual|r1')), '1b 2a');
});
t('tiebreak: payouts follow it, and list ties the organizer must settle', () => {
  const money = { buyin: 10, lines: [{ game: 'individual', scope: 'r1', place: 1, unit: '%', value: 60 }, { game: 'individual', scope: 'r1', place: 2, unit: '%', value: 40 }] };
  let setup = { par: PAR, games: { individual: true }, money, tiebreak: { method: 'cards' } };
  let pay = C.payouts(setup, tieField(), C.eventResults(setup, tieField(), null));
  assert.deepStrictEqual(pay.groups[0].rows.map(r => [r.place, r.ids[0], r.amount]), [['1', 'b', 18], ['2', 'c', 12]]);
  assert.strictEqual(pay.unsettled.length, 0);
  setup = { par: PAR, games: { individual: true }, money, tiebreak: { method: 'manual' } };
  pay = C.payouts(setup, tieField(), C.eventResults(setup, tieField(), null));
  assert.deepStrictEqual(pay.unsettled.map(u => [u.key, u.place, u.ids.length, u.amount]), [['individual|r1', 1, 3, 30]]);
  assert.strictEqual(pay.groups[0].rows[0].amount, 10);   // split until the organizer settles it
  setup.tieOrder = { 'individual|r1': ['c'] };
  pay = C.payouts(setup, tieField(), C.eventResults(setup, tieField(), null));
  assert.deepStrictEqual(pay.groups[0].rows.map(r => [r.place, r.ids[0], r.amount]), [['1', 'c', 18], ['T2', 'a', 6], ['T2', 'b', 6]]);
  assert.deepStrictEqual(pay.unsettled.map(u => [u.place, u.ids.length]), [[2, 2]]);
});
t('tiebreak: teams use the team card and total handicap', () => {
  const r = C.eventResults({ par: PAR, tiebreak: { method: 'lowhc' } }, tieField(), { list: [['a', 'b'], ['c', 'b']], mode: 'combined' });
  assert.ok(r.rounds[0].team.every(x => x.pos));
});

t('team skins: best ball and combined', () => {
  const card = first => { const c = Array(18).fill(null); c[0] = first; return c; };
  const ps = [['a', 3], ['b', 6], ['c', 4], ['d', 4]].map(([id, f]) => ({ id, name: id.toUpperCase(), ch: 0, strokes: card(f) }));
  const teams = { list: [['a', 'b'], ['c', 'd']], mode: 'combined' };
  const st = mode => C.standings({ par: PAR, games: { gross: { on: true, mode } } }, ps, teams).skins.gross;
  assert.deepStrictEqual(st('individual').won, { a: 1 });
  assert.deepStrictEqual(st('best').won, { 'team-1': 1 });
  assert.deepStrictEqual(st('combined').won, { 'team-2': 1 });   // 9 against 8
  assert.deepStrictEqual(st('combined').members, { 'team-1': ['a', 'b'], 'team-2': ['c', 'd'] });
  // D isn't in gross skins: team 2 can't play combined, and plays best ball with C alone
  const out = { par: PAR, games: { gross: { on: true, mode: 'combined' } }, skinsIn: { d: 'none' } };
  assert.deepStrictEqual(C.standings(out, ps, teams).skins.gross.won, { 'team-1': 1 });
  out.games.gross.mode = 'best';
  assert.deepStrictEqual(C.standings(out, ps, teams).skins.gross.members, { 'team-1': ['a', 'b'], 'team-2': ['c'] });
  // no teams yet
  const none = C.standings({ par: PAR, games: { gross: { on: true, mode: 'best' } } }, ps, null).skins.gross;
  assert.strictEqual(none.ready, false); assert.strictEqual(none.why, 'teams');
});
t('team skins: net uses each player\'s strokes, money splits among the team', () => {
  const si = PAR.map((_, i) => i + 1);
  const card = first => { const c = Array(18).fill(null); c[0] = first; return c; };
  const ps = [{ id: 'a', name: 'A', ch: 0, cards: [card(4)] }, { id: 'b', name: 'B', ch: 0, cards: [card(5)] }, { id: 'c', name: 'C', ch: 18, cards: [card(5)] }, { id: 'd', name: 'D', ch: 0, cards: [card(6)] }];
  const setup = { par: PAR, si, games: { net: { on: true, mode: 'best' } }, money: { netBuyin: 10, lines: [{ game: 'net', scope: 'r1', unit: '%', value: 100 }] } };
  const res = C.eventResults(setup, ps, { list: [['a', 'b'], ['c', 'd']], mode: 'combined' });
  assert.deepStrictEqual(res.rounds[0].skins.net.won, {});   // A 4, C 5 net 4: tied
  ps[0].cards[0][0] = 3;
  const res2 = C.eventResults(setup, ps, { list: [['a', 'b'], ['c', 'd']], mode: 'combined' });
  const pay = C.payouts(setup, ps, res2);
  assert.deepStrictEqual(pay.groups[0].rows.map(r => [r.team, r.ids, r.amount]), [[1, ['a', 'b'], 40]]);
  assert.strictEqual(pay.byPlayer.a.won, 20); assert.strictEqual(pay.byPlayer.b.won, 20); assert.strictEqual(pay.byPlayer.c.won, 0);
});
t('team skins: older events default to individual', () => {
  assert.strictEqual(C.gamesNorm({ skins: { on: true, net: true } }).net.mode, 'individual');
  assert.strictEqual(C.gamesNorm({ gross: { on: true, mode: 'nope' } }).gross.mode, 'individual');
});

console.log(n + ' tests passed');
