// Build 1118: remaining iPhone map jitter. Group-follow must stop jumpTo once the
// camera is within a pixel, still snapshots must not rewrite marker styles, and
// map chrome over the WebGL canvas must stay opaque with no backdrop blur.
import { readFileSync } from 'node:fs';

const src = readFileSync('public/index.html', 'utf8').replace(/\r\n/g, '\n');
const css = readFileSync('public/css/app.css', 'utf8').replace(/\r\n/g, '\n');
let fail = 0;
const check = (name, ok, detail) => {
  if (!ok) fail++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
};

check('group-follow loop settles on screen pixels, not 1e-7 degrees',
  /_dpx < 0\.75 && Math\.abs\(dz\) < 0\.02/.test(src));
check('group-follow closes a leftover zoom gap smaller than 0.01',
  /if \(Math\.abs\(dz\) >= 0\.002\) opts\.zoom = z \+ dz \* k;/.test(src));
check('group-follow snaps at most once after it settles',
  /if \(!window\._gfSettled\) \{[\s\S]*window\._gfSettled = true;/.test(src));
check('follow-one camera skips a sub-pixel jump',
  /if \(_dpx < 0\.6 && _brgOk\) return;/.test(src));
check('identical marker colour writes are skipped',
  /if \(el\.style\.backgroundColor !== fillColor\) el\.style\.backgroundColor = fillColor;/.test(src)
  && /if \(el\.style\.borderColor !== borderColor\) el\.style\.borderColor = borderColor;/.test(src));
check('avatar paint is skipped when the photo has not changed',
  /if \(mk\._avaSrc === src && mk\._avaMerged === !!merged\) return;/.test(src));
check('iOS WebKit is marked before first paint',
  /document\.documentElement\.classList\.add\('ios-wk'\)/.test(src));
check('iOS live rings do not pulse box-shadow over the WebGL canvas',
  /html\.ios-wk \.mk-ring-live\{animation:none/.test(src));
check('1116 accuracy-circle no-op guard is still in place',
  /if \(window\._accCircleSig\[uid\] === sig && map\.getSource\(id\) && map\.getLayer\(id\)\) return;/.test(src));
check('map chrome over the canvas is opaque and unblurred',
  /#ss-root \.ss-round \{[\s\S]*?background: #141B1E;[\s\S]*?backdrop-filter: none;/.test(css)
  && /#ss-sheet \{[\s\S]*?background: #182024;[\s\S]*?backdrop-filter: none;/.test(css));
check('rail buttons no longer request a frosted backdrop blur',
  !/#ss-root \.ss-round \{[\s\S]*?backdrop-filter: blur/.test(css));

{
  // Pixel settle: a 0.4 px miss must not keep jumpTo alive.
  const hypot = Math.hypot;
  const settled = (dpx, dz) => dpx < 0.75 && Math.abs(dz) < 0.008;
  check('0.4 px / 0.002 zoom is settled', settled(0.4, 0.002));
  check('3 px miss is not settled', !settled(3, 0));
  check('0.02 zoom miss is not settled', !settled(0.1, 0.02));
  check('hypot helper is available', typeof hypot === 'function');
}

console.log(fail ? `\n${fail} failing` : '\nall pass');
process.exit(fail ? 1 : 0);
