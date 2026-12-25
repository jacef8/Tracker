// Build 1124: walkie-talkie status lines stay inside the bottom bar on a narrow phone,
// and dismissing a person's drawer keeps following them on the map.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const idx = readFileSync('public/index.html', 'utf8').replace(/\r\n/g, '\n');
const vj = readFileSync('public/voice.js', 'utf8').replace(/\r\n/g, '\n');
const css = readFileSync('public/css/app.css', 'utf8').replace(/\r\n/g, '\n');
let fail = 0;
const check = (name, ok, detail) => {
  if (!ok) fail++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
};

check('build is 1126',
  /var APP_BUILD = 1126;/.test(idx) && JSON.parse(readFileSync('public/version.json', 'utf8')).build === 1126);

check('talker status is no longer locked to a 15px line',
  !/#gv-bar \.gv-talker \{[^}]*height:\s*15px/.test(vj)
  && /#gv-bar \.gv-talker \{[^}]*white-space:\s*normal/.test(vj)
  && /#gv-bar \.gv-talker \{[^}]*overflow-wrap:\s*anywhere/.test(vj));
check('the talk bar sits above the home indicator with room under the status',
  /bottom:\s*calc\(8px \+ env\(safe-area-inset-bottom,0px\)\)/.test(vj)
  && /padding:\s*10px 10px 12px/.test(vj));
check('no-answer copy tells the caller to hold and leave a voice message',
  /setStatus\('No answer\. Hold the button to leave a voice message\.'/.test(idx));
check('the 20s no-answer line is still plain',
  /No answer yet — they got a notification/.test(vj));
check('every shipped bar status is a complete sentence or short phrase',
  /waiting for others/.test(vj) && /Tap here to hear them/.test(vj) && /Mic blocked/.test(vj));
check('map chrome lifts with the live talk-bar height',
  /--gv-bar-lift/.test(vj) && /var\(--gv-bar-lift/.test(css));

check('tapping a live pin follows that person',
  /window\._ssOpenPerson = function \(uid\) \{[\s\S]*?mk\._isLive[\s\S]*?window\._followUser\(uid/.test(idx));
check('opening a person no longer flies with _ssFind that stops follow',
  !/window\._ssOpenPerson = function \(uid\) \{[\s\S]*?window\._ssSetStop\('half'\);\s*window\._ssFind\(uid\);/.test(idx));
check('closing the person drawer does not stop follow',
  /window\._ssClosePerson = function \(\) \{[\s\S]*?sh\.classList\.remove\('person'\)/.test(idx)
  && !/window\._ssClosePerson = function \(\) \{[\s\S]*?stopFollowing/.test(idx.slice(idx.indexOf('window._ssClosePerson'), idx.indexOf('window._ssFind'))));
check('closing the person drawer puts it away so the map is visible',
  /window\._ssClosePerson = function \(\) \{[\s\S]*?_ssSetStop\('peek'\)/.test(idx));
check('swiping the person drawer to peek closes it without ending follow',
  /if \(next === 'peek' && sh\.classList\.contains\('person'\)\)/.test(idx)
  && /window\._ssClosePerson\(\)/.test(idx));
check('a sheet swipe is not treated as a map pan that ends follow',
  /_ssSheetDragging/.test(idx) && /_ssSheetGestureUntil/.test(idx)
  && /if \(_sheetOwnsGesture\(ev\)\) \{ armed = false; return; \}/.test(idx));
check('map dragstart ignores a person-drawer gesture',
  /collapsing the person drawer is not a map drag/.test(idx)
  && /_st\.closest\('#ss-sheet'\)/.test(idx));
check('Find on map can still release follow when asked',
  /window\._ssFind = function \(uid, keepFollow\)/.test(idx)
  && /if \(!keepFollow\)/.test(idx));

{
  const closeSrc = idx.slice(idx.indexOf('window._ssClosePerson = function'), idx.indexOf('window._ssFind = function'));
  const openSrc = idx.slice(idx.indexOf('window._ssOpenPerson = function'), idx.indexOf('window._ssFollowPerson = function'));
  const calls = [];
  const window = {
    _followUser: (uid, name) => calls.push(['follow', uid, name]),
    _ssFind: (uid, keep) => calls.push(['find', uid, keep]),
    _ssSetStop: (st) => calls.push(['stop', st]),
  };
  const userMarkers = { jim: { _isLive: true, _name: 'Jim' }, parked: { _isLive: false, _name: 'Pat' } };
  const sheet = { classList: { add() {}, remove() { calls.push(['unperson']); } } };
  const $ = (id) => (id === 'ss-sheet' ? sheet : null);
  let openUid = null;
  const drawCard = () => {};
  new Function('window', 'userMarkers', '$', 'drawCard',
    'var openUid = null;\n' + openSrc + '\n' + closeSrc + '\nwindow._ssOpenPerson("jim");\nwindow._ssClosePerson();\nwindow._ssOpenPerson("parked");'
  )(window, userMarkers, $, drawCard);
  check('live pin tap starts follow', calls.some((c) => c[0] === 'follow' && c[1] === 'jim'));
  check('closing the drawer leaves that follow running',
    calls.filter((c) => c[0] === 'follow').length === 1
    && calls.some((c) => c[0] === 'unperson')
    && calls.some((c) => c[0] === 'stop' && c[1] === 'peek')
    && !calls.some((c) => c[0] === 'find' && c[1] === 'jim'));
  check('a parked pin is found without killing follow',
    calls.some((c) => c[0] === 'find' && c[1] === 'parked' && c[2] === true));
}

function extractBarCss() {
  const a = vj.indexOf('s.textContent = `');
  const b = vj.indexOf('`;', a);
  if (a < 0 || b < 0) throw new Error('voice bar CSS not found');
  return vj.slice(a + 's.textContent = `'.length, b);
}

function layoutPage(statuses) {
  const list = Array.isArray(statuses) ? statuses : [statuses];
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
html,body{margin:0;height:100%;background:#1b3a1b;overflow:hidden}
${extractBarCss()}
</style></head><body>
<div id="gv-bar">
  <div class="gv-leds"><div class="gv-ind" id="gv-tx"><span class="gv-led"></span>TX</div><div class="gv-ind" id="gv-rx"><span class="gv-led"></span>RX</div></div>
  <div class="gv-meta"><div class="gv-name">Jim</div><div class="gv-talker" id="gv-talker" style="color:#f0a500"></div></div>
  <button id="gv-ptt"><span class="gv-ptt-hint">HOLD</span></button>
  <button class="gv-icon" id="gv-log">↺</button>
  <button class="gv-icon" id="gv-leave">✕</button>
</div>
<script>
  const statuses = ${JSON.stringify(list)};
  const bar = document.getElementById('gv-bar');
  const talker = document.getElementById('gv-talker');
  const reports = statuses.map((status) => {
    talker.textContent = status;
    const br = bar.getBoundingClientRect();
    const tr = talker.getBoundingClientRect();
    return {
      status: talker.textContent,
      talkerLines: Math.round(tr.height / (parseFloat(getComputedStyle(talker).lineHeight) || 16)),
      talkerBottom: tr.bottom,
      barBottom: br.bottom,
      barTop: br.top,
      viewH: window.innerHeight,
      clipped: tr.bottom > br.bottom - 6 || br.bottom > window.innerHeight - 4 || tr.top < br.top,
      overflow: talker.scrollHeight > talker.clientHeight + 1
    };
  });
  talker.textContent = statuses[0];
  document.body.setAttribute('data-report', JSON.stringify(reports));
</script>
</body></html>`;
}

const chrome = ['google-chrome', 'chromium', 'chromium-browser'].find((bin) => {
  const r = spawnSync(bin, ['--version'], { encoding: 'utf8' });
  return r.status === 0;
});
check('headless Chrome is available for the mobile layout check', !!chrome);

if (chrome) {
  const dir = join(tmpdir(), 'gl-talkbar-1124');
  mkdirSync(dir, { recursive: true });
  const profile = join(dir, 'chrome-profile');
  mkdirSync(profile, { recursive: true });
  const chromeArgs = (extra) => [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
    '--no-first-run', '--disable-extensions', `--user-data-dir=${profile}`,
    ...extra,
  ];
  const statuses = [
    'No answer. Hold to leave a voice message.',
    'No answer. Hold the button to leave a voice message.',
    'No answer yet. They got a notification.',
    'No answer yet — they got a notification',
    'Mic blocked. Allow it in settings.',
    'waiting for others…',
    '✓ Connected — Jim, Lexi, Jax',
  ];
  const widths = [360, 390, 430];
  for (const w of widths) {
    const file = join(dir, `bar-${w}.html`);
    writeFileSync(file, layoutPage(statuses));
    const dump = spawnSync(chrome, chromeArgs([
      `--window-size=${w},844`, '--dump-dom', `file://${file}`,
    ]), { encoding: 'utf8', timeout: 25000 });
    const m = /data-report="([^"]*)"/.exec(dump.stdout || '');
    let reports = null;
    try { reports = m ? JSON.parse(m[1].replace(/&quot;/g, '"')) : null; } catch (e) { reports = null; }
    if (!Array.isArray(reports)) {
      check(`status layout measured at ${w}px`, false, dump.stderr || dump.error || 'no report');
      continue;
    }
    for (const report of reports) {
      const ok = dump.status === 0 && report && !report.clipped && !report.overflow
        && report.talkerBottom <= report.barBottom - 6
        && report.barBottom <= report.viewH - 4;
      check(`status fits at ${w}px: ${report.status}`, ok, JSON.stringify(report));
    }
  }
  const demo = join(dir, 'no-answer-390.html');
  writeFileSync(demo, layoutPage('No answer. Hold the button to leave a voice message.'));
  const demoShot = '/tmp/talkbar-no-answer-390.png';
  spawnSync(chrome, chromeArgs([
    '--window-size=390,844', `--screenshot=${demoShot}`, `file://${demo}`,
  ]), { encoding: 'utf8', timeout: 25000 });
  check('wrote the no-answer mobile screenshot', existsSync(demoShot), demoShot);
}

console.log(fail ? `\n${fail} failing` : '\nall pass');
process.exit(fail ? 1 : 0);
