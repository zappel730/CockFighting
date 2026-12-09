/* Cock Fight points: the organizer sets how many points each hole result is worth.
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
  const DEFAULT_POINTS = { albatross: 8, eagle: 5, birdie: 2, par: 0, bogey: -1, double: -3, triple: -5 };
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

  const api = { RESULTS, DEFAULT_POINTS, MIN, MAX, result, normalize, points, fmt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Cockfight = api;
})(typeof window !== 'undefined' ? window : this);
