// Run with: node tests/games.test.js
const G = require('../app/games.js');
const assert = require('assert');
const PAR = [4,5,3,4,4,4,3,5,4, 4,4,3,5,4,4,3,4,5];
const SI  = [7,3,17,1,11,9,15,5,13, 8,2,18,4,12,10,16,6,14];
const pad = a => Array.from({length:18}, (_, i) => a[i] ?? null);
function round(names, scores, games, extra = {}) {
  return Object.assign({ players: names.map(n => ({ name: n, hcp: 0 })), course: { par: PAR, si: SI },
    scores: scores.map(pad), holeIn: {}, pairing: 0, allow: 100, games }, extra);
}
const zeroSum = r => assert.ok(Math.abs(r.total.reduce((a, b) => a + b, 0)) < 0.01, 'money must be zero-sum');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); };

t('skins: outright win and carry-over', () => {
  const r = G.computeAll(round(['A','B','C'], [[4,5,3],[4,4,4],[5,5,3]], { skins: { on: true, stake: 2, carry: true, mode: 'each' } }));
  // hole1 tie A/B, hole2 B wins 2 skins = +8, hole3 tie A/C carry
  assert.deepStrictEqual(r.total, [-4, 8, -4]); zeroSum(r);
});
t('skins: buy-in pot split by skins', () => {
  const r = G.computeAll(round(['A','B','C'], [[3,5],[4,4],[5,5]], { skins: { on: true, stake: 10, carry: true, mode: 'pot' } }));
  // A wins h1, B wins h2: pot of 30 split 15/15
  assert.deepStrictEqual(r.total, [5, 5, -10]);
});
t('skins: handicap strokes on hardest hole', () => {
  const st = round(['A','B'], [[4],[5]], { skins: { on: true, stake: 1, carry: true, net: true } });
  st.players[1].hcp = 1; // B gets a stroke on SI 1 (hole 4), not hole 1
  assert.deepStrictEqual(G.computeAll(st).total, [1, -1]);
  st.scores = [pad([4,5,3,4]), pad([4,5,3,5])];
  assert.deepStrictEqual(G.computeAll(st).total, [0, 0]); // hole 4 net tie
});
t('nassau: front nine match play, 1v1', () => {
  const a = [4,4,4,4,4,4,4,4,4], b = [5,4,4,4,4,4,4,4,4];
  const r = G.computeAll(round(['A','B'], [a, b], { nassau: { on: true, front: 5, back: 5, overall: 5 } }));
  assert.deepStrictEqual(r.total, [5, -5]); // only front settled
});
t('nassau: auto-press creates second bet', () => {
  const a = [4,4,4,4,4,4,4,4,4], b = [5,5,4,4,4,4,4,4,3];
  // A 2 up after hole 2 -> press from hole 3; B wins hole 9: main A 1 up (+5 A), press B 1 up (+5 B) => 0
  const r = G.computeAll(round(['A','B'], [a, b], { nassau: { on: true, front: 5, back: 5, overall: 5, press: true } }));
  assert.deepStrictEqual(r.total, [0, 0]);
  assert.ok(r.games.nassau.log.some(l => l.includes('press 1')));
});
t('nassau: team best ball', () => {
  const s = [[4,4,4,4,4,4,4,4,4],[6,6,6,6,6,6,6,6,6],[5,5,5,5,5,5,5,5,5],[5,5,5,5,5,5,5,5,5]];
  const r = G.computeAll(round(['A','B','C','D'], s, { nassau: { on: true, fmt: 'teams', front: 5, back: 5, overall: 5 } }));
  assert.deepStrictEqual(r.total, [5, 5, -5, -5]); zeroSum(r);
});
t('wolf: partner win, lone wolf loss', () => {
  const st = round(['A','B','C','D'], [[4,5],[5,4],[5,5],[6,6]], { wolf: { on: true, stake: 1, lone: 2, blind: 3, ties: 'push', last: false } });
  st.holeIn.wolf = { 0: '2', 1: 'lone' }; // h1 wolf A picks C -> A&C(4) beat B&D(5): A,C +1 B,D -1
  // h2 wolf B alone: B 4 vs best of others 5 -> wins 2x: B +6, others -2
  assert.deepStrictEqual(G.computeAll(st).total, [-1, 5, -1, -3]);
});
t('nines: 5-3-1 and ties', () => {
  const r = G.computeAll(round(['A','B','C'], [[4,4],[5,4],[6,6]], { nines: { on: true, stake: 1 } }));
  // h1: 5,3,1  h2: 4,4,1 -> pts 9,7,2 over 2 holes (avg 6)
  assert.deepStrictEqual(r.total, [3, 1, -4]); zeroSum(r);
});
t('vegas: numbers, birdie flip, 10+ first', () => {
  // h1: AB 4,5 =45 vs CD 5,6 =56 -> AB +11; h2 (par 5): A birdie 4 => CD flipped 65 vs AB 45 -> +20
  const r = G.computeAll(round(['A','B','C','D'], [[4,4],[5,5],[5,6],[6,5]], { vegas: { on: true, stake: 1, flip: true, big: true } }));
  assert.deepStrictEqual(r.total, [31, 31, -31, -31]);
  const r2 = G.computeAll(round(['A','B','C','D'], [[4],[10],[5],[5]], { vegas: { on: true, stake: 1, flip: false, big: true } }));
  assert.deepStrictEqual(r2.total, [-49, -49, 49, 49]); // 104 vs 55
});
t('scotch: points and sweep', () => {
  const st = round(['A','B','C','D'], [[4],[4],[5],[5]], { scotch: { on: true, stake: 1, lowBall: 2, lowTotal: 2, prox: 1, birdie: true, sweep: true } });
  st.holeIn.scotch = { 0: 'A' };
  // AB win low ball 2 + total 2 + prox 1 = 5, sweep doubles to 10
  assert.deepStrictEqual(G.computeAll(st).total, [10, 10, -10, -10]);
});
t('birdies: eagle counts double', () => {
  const r = G.computeAll(round(['A','B','C'], [[3,5],[4,5],[4,5]], { birdies: { on: true, stake: 1, eagle: 2 } }));
  // h1 par4 A birdie: +2; h2 par5 nobody
  assert.deepStrictEqual(r.total, [2, -1, -1]);
});
t('blocked games are skipped', () => {
  const r = G.computeAll(round(['A','B'], [[4],[5]], { wolf: { on: true }, nines: { on: true }, lrc: { on: true } }));
  assert.deepStrictEqual(Object.keys(r.games), []);
});
t('settle: fewest payments', () => {
  assert.deepStrictEqual(G.settle([10, -4, -6]), [[2, 0, 6], [1, 0, 4]]);
});
console.log(n + ' tests passed');
