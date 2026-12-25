// Build 1120: payload slimming, cache headers, timer throttling, diagnostic writes,
// and the native-iOS GPS watchdog must stay in place.
import { readFileSync, existsSync } from 'node:fs';
import { stripIndexHtml, stripJs } from './strip-comments.mjs';

const src = readFileSync('public/index.html', 'utf8').replace(/\r\n/g, '\n');
const server = readFileSync('server.js', 'utf8');
const sw = readFileSync('public/sw.js', 'utf8');
const build = readFileSync('tools/build-web.mjs', 'utf8');
let fail = 0;
const check = (name, ok, detail) => {
  if (!ok) fail++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
};

check('build is 1126 in the page and version.json',
  /var APP_BUILD = 1126;/.test(src) && JSON.parse(readFileSync('public/version.json', 'utf8')).build === 1126);
check('source CSS/JS still use the build query so a no-build open still caches',
  /\/css\/app\.css\?v=1126/.test(src) && /\/js\/gl-honesty\.js\?v=1126/.test(src) && /\/js\/gl-gpx\.js\?v=1126/.test(src));

const stripped = stripIndexHtml(src);
check('comment strip keeps APP_BUILD and the crew-sheet grab handle',
  /var APP_BUILD = 1126;/.test(stripped) && /id="ss-grab"/.test(stripped));
check('comment strip removes the bulk of source comments',
  stripped.length < src.length * 0.8, `${src.length} -> ${stripped.length}`);
check('URLs inside strings survive comment stripping',
  stripJs('var u = "https://tracker.example/a"; // gone').includes('https://tracker.example/a'));

check('build writes hashed assets, a stripped index, and precompressed copies',
  /stripIndexHtml/.test(build) && /writeCompressed/.test(build) && /manifest/.test(build));
check('server prefers precompressed files and hashed immutable caching',
  /existsSync\(file \+ '\.br'\)/.test(server)
  && /max-age=31536000, immutable/.test(server)
  && /\\\.\[a-f0-9\]\{10\}\\\.\(js\|css\)/.test(server));
check('GeoJSON overlays cache for a week instead of five minutes',
  /max-age=604800/.test(server) && !/geojson[\s\S]{0,80}max-age=300/.test(server));
check('service worker keeps county overlays for a week',
  /geojson/.test(sw) && /7 \* 24 \* 60 \* 60 \* 1000/.test(sw));

check('rail buttons no longer poll every 700 ms',
  !/setInterval\(syncRailBtns, 700\)/.test(src)
  && /setInterval\(function \(\) \{ if \(!document\.hidden\) syncRailBtns\(\); \}, 4000\)/.test(src));
check('watch heartbeat timer matches the 20 s write gate',
  /setInterval\(function \(\) \{ window\._watchTick\(false\); \}, 20000\)/.test(src));
check('GPS chip, member ages, road-table button, and trip draw skip a hidden page',
  /if \(!document\.hidden\) window\._updateGpsChip\(\)/.test(src)
  && /if \(!document\.hidden\) window\._msAgeTick\(\)/.test(src)
  && /if \(document\.hidden\) return; var b = document\.getElementById\('layer-roadtable-btn'\)/.test(src)
  && /if \(!document\.hidden\) window\._tripDraw\(\)/.test(src));
check('group-follow tick skips a hidden document',
  /function _groupFollowTick\(force\) \{\n  if \(!force && document\.hidden\) return true;/.test(src));
check('settled group-follow stops the 60 fps frame loop',
  /window\._gfLoopOn = false;\n      return;/.test(src)
  && /if \(!window\._gfSettled\) window\._gfStartLoop\(\);/.test(src));
check('ordinary diagnostic writes are gated to 8 minutes and skip a hidden page',
  /if \(!force && !window\._diagAdminOpen\) \{\n        if \(document\.hidden\) return;\n        if \(window\._diagLastWrite && now - window\._diagLastWrite < 8 \* 60000\) return;/.test(src));
check('map failure can still force a diagnostic write',
  /window\._writeDiag\(true\)/.test(src));
check('iOS native watchdog never arms a web watchPosition',
  /function _gpsWatchdogTick\(\) \{[\s\S]*if \(_iosFixBridge\(\)\) \{[\s\S]*glRestartLocation[\s\S]*\} else \{\n        window\._armWebWatch\(true\);/.test(src));

check('1119 grab-handle sheet is still present',
  /id="ss-grab"/.test(src) && !/id="ss-stops"/.test(src));
check('72-hour stale-pin default is still present',
  /window\._STALE_CUTOFFS/.test(src) && /72h/.test(src));
check('Me / Crew labels are still present',
  /<span class="ss-lab">Me<\/span>/.test(src) && /<span class="ss-lab">Crew<\/span>/.test(src));
check('iPhone jitter settle is still present',
  /_dpx < 0\.75 && Math\.abs\(dz\) < 0\.02/.test(src));

if (existsSync('public/dist/index.html')) {
  const built = readFileSync('public/dist/index.html', 'utf8');
  check('built page points at hashed CSS/JS',
    /\/dist\/app\.[a-f0-9]{10}\.css/.test(built) && /\/dist\/gl-honesty\.[a-f0-9]{10}\.js/.test(built));
  check('built page is smaller than source', built.length < src.length);
}

console.log(fail ? `\n${fail} failing` : '\nall pass');
process.exit(fail ? 1 : 0);
