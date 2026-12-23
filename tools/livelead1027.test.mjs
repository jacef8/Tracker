// Live lead used to draw a moving pin ahead of its last fix. That projection is what sent
// pins through stops and turns. The pin now lands on the confirmed fix and waits.
//
// Usage:  node tools/livelead1027.test.mjs [index.html]
import { readFileSync } from 'node:fs';
const _arg = process.argv[2] || 'public/index.html';
const file = /.html$/.test(_arg) ? _arg : _arg.replace(/[/]$/, '') + '/index.html';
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
const fnSrc = constSrc + '\n' + src.slice(a, b);
{
  let parses = true; try { new Function(fnSrc); } catch (e) { parses = false; }
  check('extraction: EXTRAP_* constants + _animateMarker text parse on their own', parses, `${fnSrc.split('\n').length} lines`);
}
function extractFn(name) {
  const s = src.indexOf('function ' + name + '(');
  let d = 0, end = -1;
  for (let j = src.indexOf('{', s); j < src.length; j++) {
    if (src[j] === '{') d++; else if (src[j] === '}') { d--; if (d === 0) { end = j; break; } }
  }
  return src.slice(s, end + 1);
}
const metersApart = new Function(extractFn('metersApart') + '\n return metersApart;')();
check('source: live lead no longer rewrites the destination past the fix',
  !/toLat = _fixLat \+ \(_leadM/.test(src) && !/LIVE_REACH_FRAC \* _ex\.legM/.test(src.slice(a, b)));

const clock = { t: 100000 };
const rafs = [];
const win = { _pinSpringOff: true, _resumeSnapUntil: 0 };
const anim = new Function('window', 'document', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame',
  'metersApart', 'map', '_updateMarkerGrouping',
  fnSrc + '\n return _animateMarker;')(
  win, { visibilityState: 'hidden', body: { classList: { contains: () => false } } },
  { now: () => clock.t },
  (step) => { rafs.push(step); return rafs.length; },
  () => {},
  metersApart, {}, () => {});

const LAT = 30.44, LNG = -84.9;
const m = {
  _uid: 'u', _curLngLat: [LNG, LAT], _ll: [LNG, LAT], _ts: Date.now() - 10000, _lastFixAt: clock.t - 10000, _anim: null,
  getLngLat() { return { lng: this._curLngLat[0], lat: this._curLngLat[1] }; },
  setLngLat(ll) { this._curLngLat = ll.slice(); return this; },
};
const dest = LAT + 400 / 111320;
anim(m, LNG, dest, null, { fixTs: Date.now() - 3000, remote: true, spd: 65, hdg: 0 });
for (let i = 0; i < 2500 && (rafs.length || i < 5); i++) {
  clock.t += 20;
  const fs = rafs.splice(0, rafs.length);
  fs.forEach((s) => s(clock.t));
}
const pastFt = (m._curLngLat[1] - dest) * 111320 * 3.28084;
check('a 3 s old 65 mph fix is drawn ON the fix, never ahead of it', pastFt <= 3, pastFt.toFixed(1) + ' ft past');
check('the pin is not left coasting after the glide', m._anim === null && !m._extrap);

console.log(fail ? `\n${fail} failing` : '\nall pass');
process.exit(fail ? 1 : 0);
