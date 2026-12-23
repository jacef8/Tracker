// Build 1116: stop the iPhone map canvas flashing while a pin glides.
// Accuracy circles, trail uploads, and local road misses must not rewrite the
// WebGL map when nothing visible changed.
import { readFileSync } from 'node:fs';

const src = readFileSync('public/index.html', 'utf8').replace(/\r\n/g, '\n');
let fail = 0;
const check = (name, ok, detail) => {
  if (!ok) fail++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
};

function extractFn(name) {
  const marker = 'window.' + name + ' = function';
  let s = src.indexOf(marker);
  if (s < 0) {
    s = src.indexOf('function ' + name + '(');
    if (s < 0) throw new Error(name + ' not found');
  }
  let d = 0, end = -1;
  for (let j = src.indexOf('{', s); j < src.length; j++) {
    if (src[j] === '{') d++;
    else if (src[j] === '}') { d--; if (d === 0) { end = j; break; } }
  }
  return src.slice(s, end + 1);
}

check('accuracy circle skips a redundant setData when the fix has not moved',
  /if \(window\._accCircleSig\[uid\] === sig && map\.getSource\(id\) && map\.getLayer\(id\)\) return;/.test(src));
check('accuracy circle does not touch the style before it is ready',
  /if \(typeof _styleReady === 'function' && !_styleReady\(\)\) return;/.test(src));
check('trail rebuild skips setData and paint when the drawn line is unchanged',
  /if \(window\._trailDrawSig\[uid\] !== _drawSig\)/.test(src));
check('trail tip skips setData when the welded tip has not moved',
  /if \(window\._trailTipSig\[uid\] === _tipSig\) return;/.test(src));
check('local road misses are not retried on every 180 ms trail rebuild',
  /Date\.now\(\) - window\._roadMissAt\[key\] < 8000/.test(src));
check('marker opacity is not rewritten when it is already the stale/live value',
  /el\.style\.opacity !== \(userMarkers\[uid\]\._soloOpacity \|\| opacity\)/.test(src));
check('seen-fix trail rebuild stays at 180 ms so road-snapped trails still land quickly',
  /_trailRenderT = setTimeout\(function \(\) \{ window\._trailRenderT = null; try \{ _renderTrailLines\(\); \} catch \(e\) \{\} \}, 180\);/.test(src));
check('pin honesty still ends the glide on the confirmed fix',
  /return \[toLng, toLat\];/.test(src));

{
  const layers = {};
  const sources = {};
  let setDataN = 0, addN = 0, removeN = 0;
  const map = {
    getLayer: (id) => layers[id] || null,
    getSource: (id) => sources[id] || null,
    addSource: (id, spec) => { sources[id] = { data: spec.data, setData(d) { setDataN++; this.data = d; } }; addN++; },
    addLayer: (spec) => { layers[spec.id] = spec; },
    removeLayer: (id) => { delete layers[id]; removeN++; },
    removeSource: (id) => { delete sources[id]; },
  };
  const win = { _accCircleSig: {} };
  const fn = new Function('window', 'map', '_styleReady', extractFn('_syncAccuracyCircle') + '\nreturn window._syncAccuracyCircle;')(
    win, map, () => true
  );
  const fix = { lat: 30.44, lng: -84.9, accuracy: 120 };
  fn('u1', fix);
  fn('u1', fix);
  fn('u1', fix);
  check('three identical poor-accuracy renders upload the circle once', setDataN === 0 && addN === 1, `setData=${setDataN} add=${addN}`);
  fn('u1', { lat: 30.441, lng: -84.9, accuracy: 120 });
  check('a moved poor-accuracy fix updates the circle', setDataN === 1, `setData=${setDataN}`);
  fn('u1', { lat: 30.441, lng: -84.9, accuracy: 20 });
  check('a sharp fix removes the circle once', !map.getLayer('acc-u1') && removeN === 1, `remove=${removeN}`);
  fn('u1', { lat: 30.441, lng: -84.9, accuracy: 20 });
  check('a second sharp fix does not remove a missing circle again', removeN === 1, `remove=${removeN}`);
}

console.log(fail ? `\n${fail} failing` : '\nall pass');
process.exit(fail ? 1 : 0);
