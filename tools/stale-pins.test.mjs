// Build 1119: inactive pins older than the cutoff stay off the map and out of
// Crew / Picks framing. Default is 72 hours. A newer location brings them back.
import { readFileSync } from 'node:fs';

const src = readFileSync('public/index.html', 'utf8').replace(/\r\n/g, '\n');
let fail = 0;
const check = (name, ok, detail) => {
  if (!ok) fail++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
};

function extractAssign(name) {
  const marker = 'window.' + name + ' = function';
  const s = src.indexOf(marker);
  if (s < 0) throw new Error(name + ' not found');
  let d = 0, end = -1;
  for (let j = src.indexOf('{', s); j < src.length; j++) {
    if (src[j] === '{') d++;
    else if (src[j] === '}') { d--; if (d === 0) { end = j; break; } }
  }
  return src.slice(s, end + 1);
}

const helpers = [
  'window._positionTs = function (data) {\n  if (!data) return 0;\n  if (typeof data.fixTs === \'number\' && data.fixTs > 0) return data.fixTs;\n  return data.ts || 0;\n};',
  'window._STALE_CUTOFFS = ' + (src.match(/window\._STALE_CUTOFFS = (\[[\s\S]*?\]);/) || [])[1] + ';',
  extractAssign('_staleCutoffKey'),
  extractAssign('_staleCutoffChoice'),
  extractAssign('_staleCutoffMs'),
  extractAssign('_staleCutoffLabel'),
  extractAssign('_isStaleDisregarded')
].join('\n');

const store = {};
const localStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); }
};
const win = {};
new Function('window', 'localStorage', 'userId', helpers + '\nreturn window;')(win, localStorage, 'me');

const now = Date.now();
check('default cutoff is 72 hours', win._staleCutoffKey() === '72h' && win._staleCutoffMs() === 72 * 3600 * 1000);
check('settings expose 6h, 12h, 24h, 72h, 7d, and Never',
  /data-k="6h"/.test(src) && /data-k="12h"/.test(src) && /data-k="24h"/.test(src)
  && /data-k="72h"/.test(src) && /data-k="7d"/.test(src) && /data-k="never"/.test(src));
check('cutoff persists in localStorage', /localStorage\.setItem\('gl_stale_cutoff'/.test(src));

const juF = { lat: 30.3, lng: -83.9, fixTs: now - 671 * 3600 * 1000, ts: now - 1000 };
check('a 671-hour-old pin is disregarded at the 72h default',
  win._isStaleDisregarded('juf', juF) === true);
check('heartbeat ts does not revive a stale location',
  win._positionTs(juF) === juF.fixTs);
check('your own pin is never disregarded',
  win._isStaleDisregarded('me', juF) === false);
check('a 2-hour-old pin stays active at 72h',
  win._isStaleDisregarded('ann', { lat: 30.4, lng: -84.2, fixTs: now - 2 * 3600 * 1000 }) === false);
check('a 48-hour-old pin stays active at the 72h default',
  win._isStaleDisregarded('kim', { lat: 30.4, lng: -84.2, fixTs: now - 48 * 3600 * 1000 }) === false);
check('an 80-hour-old pin is hidden at the 72h default',
  win._isStaleDisregarded('lee', { lat: 30.4, lng: -84.2, fixTs: now - 80 * 3600 * 1000 }) === true);

store.gl_stale_cutoff = 'never';
check('Never shows a 671-hour-old pin again',
  win._isStaleDisregarded('juf', juF) === false);
store.gl_stale_cutoff = '12h';
check('12h cutoff hides an 18-hour-old pin',
  win._isStaleDisregarded('bob', { lat: 30.4, lng: -84.2, fixTs: now - 18 * 3600 * 1000 }) === true);
store.gl_stale_cutoff = '24h';
check('24h setting hides a 48-hour-old pin',
  win._isStaleDisregarded('kim', { lat: 30.4, lng: -84.2, fixTs: now - 48 * 3600 * 1000 }) === true);
store.gl_stale_cutoff = '72h';
check('a newer fix inside the cutoff restores the pin',
  win._isStaleDisregarded('juf', { lat: 30.3, lng: -83.9, fixTs: now - 10 * 60 * 1000 }) === false);
check('hidden-section fallback label is 72 hours',
  /\|\| '72 hours'/.test(src));

check('stale members are removed from the map with their trail and accuracy circle',
  /\(_hiddenFromMap \|\| _staleOff\) && userMarkers\[uid\]/.test(src) && /window\._dropStaleMapBits\(uid\)/.test(src));
check('Crew / Picks framing excludes inactive pins even when picked',
  /if \(window\._isStaleDisregarded\(id, _sd\)\) return true;/.test(src));
check('group-follow room rows skip inactive pins',
  /_isStaleDisregarded\(uid, u\)/.test(src));
check('empty crew after the cutoff falls back to your own fix, never 0,0',
  /everyone else is older than the inactive-pin cutoff/.test(src)
  && /window\._lastGPS\.lng, window\._lastGPS\.lat/.test(src));
check('crew sheet groups inactive members under Hidden · older than',
  /Hidden · older than /.test(src) && /id="ss-hidden-toggle"/.test(src));
check('active counts ignore hidden inactive pins',
  /var active = rows\.filter\(function \(r\) \{ return !isInactive\(r\); \}\);/.test(src)
  && /checkN \+ ' check phone'/.test(src));

console.log(fail ? `\n${fail} failing` : '\nall pass');
process.exit(fail ? 1 : 0);
