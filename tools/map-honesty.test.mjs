// Live-map honesty: speed/moving state, trail chords, and non-overshooting interpolation.
import { readFileSync } from 'node:fs';
const src = readFileSync('public/index.html', 'utf8').replace(/\r\n/g, '\n');

let fail = 0;
const check = (name, ok, detail) => {
  if (!ok) fail++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
};

function extractFn(name) {
  const s = src.indexOf('function ' + name + '(');
  if (s < 0) throw new Error(name + ' not found');
  let d = 0, end = -1;
  for (let j = src.indexOf('{', s); j < src.length; j++) {
    if (src[j] === '{') d++;
    else if (src[j] === '}') { d--; if (d === 0) { end = j; break; } }
  }
  return src.slice(s, end + 1);
}

const metersApart = new Function(extractFn('metersApart') + '\nreturn metersApart;')();

// ── freshness / speed helpers ──────────────────────────────────────────────
{
  const start = src.indexOf('window._positionTs = function');
  const end = src.indexOf('window._motionOf = function', start);
  const win = { _posSeen: {} };
  new Function('window', 'metersApart', src.slice(start, end))(win, metersApart);
  const now = Date.now();
  check('positionTs prefers fixTs over a newer heartbeat ts',
    win._positionTs({ fixTs: now - 120000, ts: now - 1000 }) === now - 120000);
  check('positionTs falls back to ts only when fixTs is missing',
    win._positionTs({ ts: now - 5000 }) === now - 5000);

  const parked = { lat: 30.44, lng: -84.9, accuracy: 20, spd: 62, fixTs: now - 5000, ts: now };
  win._rowMoved('p', parked);
  win._posSeen.p.movedAt = now - 25000;
  check('a pin that has not left its accuracy circle is not moving',
    win._rowMoved('p', parked) === false);
  const moved = { lat: 30.441, lng: -84.9, accuracy: 20, spd: 40, fixTs: now };
  check('a real displacement counts as moved', win._rowMoved('p', moved) === true);
}

// ── speed gate uses movement, not heartbeat ts ─────────────────────────────
{
  check('source: speed freshness uses _positionTs, not fixTs || ts',
    /var _fresh = !!data && \(Date\.now\(\) - window\._positionTs\(data\)\) < LIVE_MS;/.test(src));
  check('source: speed hides when the row has not moved',
    /window\._rowMoved\(uid, data\)\) _fresh = false/.test(src));
  check('source: live marker animation keys off fixTs, not a heartbeat-only ts',
    /var _rep = \(data\.fixTs \|\| data\.ts \|\| 0\) \+ '@'/.test(src));
}

// ── no forward extrapolation ───────────────────────────────────────────────
{
  const a = src.indexOf('function _animateMarker(marker');
  const b = src.indexOf('// Smoothly recenter the map', a);
  const fn = src.slice(a, b);
  check('source: live lead no longer rewrites the glide target',
    !/LIVE_REACH_FRAC \* _ex\.legM/.test(fn) && !/_leadM \* Math\.cos/.test(fn));
  check('source: dead-reckoning tail no longer advances past the fix',
    !/_x\.lat \+= \(_d \* Math\.cos\(_th\)\)/.test(fn));
  check('source: glide target stays the confirmed fix',
    /return \[toLng, toLat\];/.test(fn));

  const c0 = src.lastIndexOf('var EXTRAP_MIN_MPH', a);
  const constSrc = src.slice(c0, a);
  const clock = { t: 100000 };
  const rafs = [];
  const win = { _pinSpringOff: true, _resumeSnapUntil: 0 };
  const anim = new Function('window', 'document', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame',
    'metersApart', 'map', '_updateMarkerGrouping',
    constSrc + '\n' + fn + '\nreturn _animateMarker;')(
    win, { visibilityState: 'hidden', body: { classList: { contains: () => false } } },
    { now: () => clock.t },
    (step) => { rafs.push(step); return rafs.length; },
    () => {},
    metersApart, {}, () => {});
  const LAT = 30.44, LNG = -84.9;
  const m = {
    _uid: 'u', _curLngLat: [LNG, LAT], _ll: [LNG, LAT], _ts: 1, _lastFixAt: clock.t - 10000, _anim: null,
    getLngLat() { return { lng: this._curLngLat[0], lat: this._curLngLat[1] }; },
    setLngLat(ll) { this._curLngLat = ll.slice(); return this; },
  };
  const toLat = LAT + 1700 / 111320;
  anim(m, LNG, toLat, null, { fixTs: Date.now() - 3000, remote: true, spd: 65, hdg: 0 });
  for (let i = 0; i < 2000 && rafs.length; i++) {
    clock.t += 20;
    const step = rafs.pop();
    rafs.length = 0;
    step(clock.t);
  }
  const pastM = (m._curLngLat[1] - toLat) * 111320;
  check('65 mph remote pin never draws north of its confirmed fix', pastM <= 1, pastM.toFixed(2) + ' m past');
  check('after the glide the pin is sitting on the confirmed fix', Math.abs(m._curLngLat[1] - toLat) < 1e-9);
}

// ── trails: unmatched driving gaps are not drawn as chords ─────────────────
{
  check('source: live trail render asks for road fill before drawing',
    /_roadPts = window\._roadFill\(window\._dropTrailSpikes\(allPts\)\)/.test(src));
  check('source: unmatched driving gaps are dropped rather than drawn as chords',
    /window\._trailDropChords/.test(src) && /brk: true/.test(src));
  check('source: local road graph is tried before waiting on Mapbox',
    /typeof _roadRoute === 'function'/.test(src) && /window\._roadCache\[key\] = local/.test(src));
  check('source: seen-fix trail rebuild is well under one second',
    /_trailRenderT = setTimeout\(function \(\) \{ window\._trailRenderT = null; try \{ _renderTrailLines\(\); \} catch \(e\) \{\} \}, 180\);/.test(src));

  const start = src.indexOf('var ROAD_GAP_MIN_S');
  const end = src.indexOf('window._dropTrailSpikes = function', start);
  const win = { _roadCache: {} };
  const helper = src.slice(start, end);
  new Function('window', 'metersApart', '_roadRoute', helper)(win, metersApart, () => null);
  const t0 = Date.now() - 40000;
  const pts = [
    { lat: 30.4400, lng: -84.9000, ts: t0 },
    { lat: 30.4450, lng: -84.9000, ts: t0 + 20000 },
  ];
  const dropped = win._trailDropChords(pts);
  check('a 20 s / ~550 m driving gap with no road match is marked as a break',
    dropped.length === 2 && dropped[1].brk === true, JSON.stringify(dropped[1]));
}

console.log(fail ? `\n${fail} failing` : '\nall pass');
process.exit(fail ? 1 : 0);
