// Pins must never travel past the last confirmed GPS fix. Earlier builds dead-reckoned a
// moving dot along its last heading after the glide landed; that is what sent pins through
// stops and turns into ground nobody drove. This harness runs the real _animateMarker.
//
// Usage:  node tools/deadreckon.test.mjs [index.html]
import { readFileSync } from 'node:fs';
const file = process.argv[2] || 'public/index.html';
const src = readFileSync(file, 'utf8');

let fail = 0;
const check = (name, ok, detail) => {
  if (!ok) fail++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name.padEnd(84)} ${detail || ''}`);
};

const a = src.indexOf('function _animateMarker(marker');
const b = src.indexOf('// Smoothly recenter the map', a);
if (a < 0 || b < 0) { console.error('could not extract _animateMarker'); process.exit(1); }
const c0 = src.lastIndexOf('var EXTRAP_MIN_MPH', a);
const constSrc = (c0 > 0 && a - c0 < 4000) ? src.slice(c0, a) : '';
const camSrc = (function () { const s0 = src.indexOf('function _camFollowFrame('); if (s0 < 0) return ''; let d = 0; for (let j = src.indexOf('{', s0); j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) return src.slice(s0, j + 1); } return ''; })();
const fnSrc = constSrc + '\n' + src.slice(a, b) + '\n' + camSrc;
{
  let parses = true; try { new Function(fnSrc); } catch (e) { parses = false; }
  check('extraction: EXTRAP_* constants + _animateMarker text parse on their own', parses, `${fnSrc.split('\n').length} lines`);
}
function extractFn(name) {
  const s = src.indexOf('function ' + name + '(');
  if (s < 0) throw new Error(name + ' not found in ' + file);
  let d = 0, end = -1;
  for (let j = src.indexOf('{', s); j < src.length; j++) {
    const c = src[j];
    if (c === '{') d++; else if (c === '}') { d--; if (d === 0) { end = j; break; } }
  }
  return src.slice(s, end + 1);
}
const metersApart = new Function(extractFn('metersApart') + '\n return metersApart;')();
const build = new Function('window', 'document', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame',
  'metersApart', 'map', '_updateMarkerGrouping', 'userMarkers', '_camPad', '_camPlace', 'followUid', 'headingUpOn',
  fnSrc + '\n return _animateMarker;');

check('source: the glide no longer carries a dead-reckoning tail past the fix',
  !/_x\.lat \+= \(_d \* Math\.cos\(_th\)\)/.test(src.slice(a, b)));
check('source: live lead no longer aims past the confirmed coordinates',
  !/LIVE_REACH_FRAC \* _ex\.legM/.test(src.slice(a, b)));

const FRAME_MS = 20;
function harness() {
  const clock = { t: 100000 };
  const rafs = new Map();
  let nextId = 0;
  const win = { _markerGroupMembers: null, _resumeSnapUntil: 0, _pinSpringOff: true };
  const fn = build(win, { visibilityState: 'hidden', body: { classList: { contains: () => false } } },
    { now: () => clock.t },
    (step) => { rafs.set(++nextId, step); return nextId; },
    (id) => { rafs.delete(id); },
    metersApart, { setCenter() {}, jumpTo() {} }, () => {}, {}, () => null, () => {}, null, false);
  return {
    clock, win, fn,
    advance(ms) {
      const end = clock.t + ms;
      while (rafs.size && clock.t + FRAME_MS <= end) {
        clock.t += FRAME_MS;
        const fs = [...rafs.values()]; rafs.clear(); fs.forEach((s) => s(clock.t));
      }
      clock.t = end;
      const fs = [...rafs.values()]; rafs.clear(); fs.forEach((s) => s(clock.t));
    },
  };
}
function makeMarker(lng, lat) {
  return {
    _uid: 'u', _curLngLat: [lng, lat], _ll: [lng, lat], _ts: 0, _lastFixAt: 0, _anim: null,
    getLngLat() { return { lng: this._curLngLat[0], lat: this._curLngLat[1] }; },
    setLngLat(ll) { this._curLngLat = [ll[0], ll[1]]; return this; },
  };
}
const LNG = -84.9, LAT = 30.44;
const north = (m) => LAT + m / 111320;

{
  const H = harness();
  const m = makeMarker(LNG, LAT);
  m._ts = Date.now() - 18000;
  m._lastFixAt = H.clock.t - 18000;
  const dest = north(500);
  H.fn(m, LNG, dest, null, { fixTs: Date.now() - 2000, remote: true, spd: 65, hdg: 0 });
  H.advance(40000);
  const past = (m._curLngLat[1] - dest) * 111320;
  check('65 mph pin stops on the confirmed fix and does not coast past it', past <= 1 && !m._extrap, past.toFixed(2) + ' m past');
}

{
  const H = harness();
  const m = makeMarker(LNG, LAT);
  m._ts = Date.now() - 10000;
  m._lastFixAt = H.clock.t - 10000;
  const stop = north(200);
  H.fn(m, LNG, stop, null, { fixTs: Date.now() - 1000, remote: true, spd: 40, hdg: 0 });
  H.advance(25000);
  check('a stop fix leaves the pin on the stop, not ahead of it', Math.abs(m._curLngLat[1] - stop) < 1e-9 && m._anim === null);
}

{
  const H = harness();
  const m = makeMarker(LNG, LAT);
  H.fn(m, LNG, north(80));
  H.advance(5000);
  check('own-dot glide still lands on the confirmed fix', Math.abs(m._curLngLat[1] - north(80)) < 1e-9);
}

console.log(fail ? `\n${fail} failing` : '\nall pass');
process.exit(fail ? 1 : 0);
