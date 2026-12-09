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
console.log(n + ' tests passed');
