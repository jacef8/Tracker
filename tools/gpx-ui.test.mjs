// Build 1123: Export GPX entry points, sheet, and wiring stay in the page.
import { readFileSync } from 'node:fs';

const src = readFileSync('public/index.html', 'utf8').replace(/\r\n/g, '\n');
const css = readFileSync('public/css/app.css', 'utf8');
const build = readFileSync('tools/build-web.mjs', 'utf8');
let fail = 0;
const check = (name, ok, detail) => {
  if (!ok) fail++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
};

check('the page loads the GPX generator',
  /<script src="\/js\/gl-gpx\.js\?v=1124"><\/script>/.test(src));
check('Export GPX sheet sits above the Home screen',
  /id="gpx-export-sheet"[^>]*z-index:960/.test(src));
check('Export GPX sheet is in the page',
  /id="gpx-export-sheet"/.test(src)
  && /id="gpx-export-all"/.test(src)
  && /id="gpx-export-sel"/.test(src)
  && /id="gpx-export-cats"/.test(src)
  && /id="gpx-export-status"/.test(src));
check('Pins hub and Pins drawer both open Export GPX',
  /closePinHub\(\);window\._openGpxExport\(\)/.test(src)
  && /id="gpx-export-pins-btn"/.test(src));
check('Tracks drawer and map menus also open Export GPX',
  /onclick="window\._openGpxExport && window\._openGpxExport\(\)"/.test(src)
  && /Export GPX/.test(src)
  && /window\._ssMaps/.test(src)
  && /id="hub-export-gpx"/.test(src)
  && /window\._ssTool\('gpx'\)/.test(src));
check('My Map keeps the map-first shell so Pins and Export stay reachable',
  /window\._soloMode \|\| window\._allMode/.test(src));
check('category rows name the four libraries with live counts',
  /Personal Pins/.test(src) && /Crew Pins/.test(src)
  && /Saved Tracks/.test(src) && /Drawn Roads/.test(src)
  && /gpx-export-n/.test(src));
check('export collects personal pins, crew pins, tracks, and drawn roads',
  /window\._gpxCollect = function/.test(src)
  && /getSavedPins/.test(src)
  && /lastPins/.test(src)
  && /getSavedTracks/.test(src)
  && /window\._crewRoads/.test(src));
check('download uses a GPX Blob and a mobile share-sheet fallback',
  /application\/gpx\+xml/.test(src)
  && /navigator\.canShare/.test(src)
  && /a\.download = filename/.test(src));
check('empty selection and empty libraries show a status message',
  /Pick at least one kind of map data to export/.test(src)
  && /Nothing selected is available to export/.test(src));
check('sheet CSS covers the category rows and actions',
  /#gpx-export-sheet \.gpx-export-row/.test(css)
  && /#gpx-export-sheet \.gpx-export-go/.test(css));
check('production build hashes the GPX generator with the other scripts',
  /public\/js\/gl-gpx\.js/.test(build)
  && /gl-gpx\\\.js\\\?v=/.test(build));
check('Back closes the Export GPX sheet',
  /'gpx-export-sheet'/.test(src) && /window\._closeGpxExport/.test(src));
check('what\'s new mentions the GPX export',
  /\{ b: 1123, t: 'Export your map as a GPX file'/.test(src));
try {
  const built = readFileSync('public/dist/index.html', 'utf8');
  check('built page points at the hashed GPX generator',
    /\/dist\/gl-gpx\.[a-f0-9]{10}\.js/.test(built));
} catch (e) {
  check('built page points at the hashed GPX generator', false, String(e.message || e));
}

console.log(fail ? `\n${fail} failing` : '\nall pass');
process.exit(fail ? 1 : 0);
