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
t('default points', () => {
  assert.strictEqual(C.points(3, 4), 2);
  assert.strictEqual(C.points(9, 4), -5);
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
  assert.strictEqual(p.par, 0);
  assert.strictEqual(p.bogey, -1);
  assert.strictEqual(p.eagle, 50);
  assert.strictEqual(p.double, -50);
  assert.strictEqual(p.albatross, 8);
  assert.deepStrictEqual(C.normalize(null), C.DEFAULT_POINTS);
});
console.log(n + ' tests passed');
