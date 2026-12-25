// Build 1125: Switch circle rows show crew names, and Home is reachable from the map
// and from the Switch circle drawer.
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const src = readFileSync('public/index.html', 'utf8').replace(/\r\n/g, '\n');
const css = readFileSync('public/css/app.css', 'utf8').replace(/\r\n/g, '\n');
let fail = 0;
const check = (name, ok, detail) => {
  if (!ok) fail++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
};

check('build is 1127 in the page and version.json',
  /var APP_BUILD = 1127;/.test(src) && JSON.parse(readFileSync('public/version.json', 'utf8')).build === 1127);

check('Switch circle rows still render avatar, name, subtitle, and chevron',
  /window\._ssCircle = function \(\) \{[\s\S]*ss-who[\s\S]*ss-name[\s\S]*ss-where[\s\S]*ss-go/.test(src)
  && /data-k="' \+ esc\(r\.key\)/.test(src)
  && /window\._ssPickCircle/.test(src));

check('other-circle chevrons have an explicit compact size',
  /#ss-pop \.ss-go \{[\s\S]*width:\s*18px[\s\S]*height:\s*18px[\s\S]*flex:\s*0 0 18px/.test(css));

check('Switch circle names stay high-contrast',
  /#ss-pop \.ss-name \{[^}]*color:\s*var\(--v2-ink/.test(css)
  && /#ss-root \.ss-name \{[^}]*color:\s*var\(--v2-ink/.test(css));

check('circle switcher prefers the saved crew name',
  /window\._roomSwitcherRows = function \(\) \{[\s\S]*_cleanName\(circles\[key\]\)[\s\S]*_prettyGroup\(key\)/.test(src));

check('map chrome has a Home button that leaves the circle',
  /id="ss-home"[^>]*onclick="window\._ssHome\(\)"/.test(src)
  && /aria-label="Back to Home"/.test(src));

check('Switch circle drawer keeps Back to Home outside the scrolling list',
  /id="ss-pop-home"[^>]*onclick="window\._ssHome\(\)"/.test(src)
  && /Back to Home/.test(src)
  && /pop\('Switch circle', h, true\)/.test(src)
  && /hb\.hidden = !home/.test(src));

check('Tools still offers Home',
  /window\._ssTool\('home'\)/.test(src) && />Home<\/button>/.test(src));

check('Home uses the existing leave-map path',
  /window\._ssHome = function \(\) \{[\s\S]*switch-group-btn[\s\S]*b\.click\(\)/.test(src)
  && /document\.getElementById\('switch-group-btn'\)\.addEventListener\('click'/.test(src)
  && /localStorage\.removeItem\('gl_group'\)/.test(src));

check('what\'s new mentions the Switch circle and Home fix',
  /\{ b: 1125, t: 'Switch circle shows every crew name'/.test(src));

function layoutPage() {
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="app.css">
<style>
  html, body { background: #1a2a1a; height: 100%; }
  body.simple-ui #ss-root.on { display: block; }
</style>
</head>
<body class="simple-ui gl-shell ui-v2">
<svg width="0" height="0" style="position:absolute" aria-hidden="true">
  <symbol id="ss-i-down" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></symbol>
  <symbol id="ss-i-home" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/></symbol>
  <symbol id="ss-i-x" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></symbol>
</svg>
<div id="ss-root" class="on" aria-label="GroundLink map">
  <div id="ss-top">
    <button id="ss-circle" type="button"><span class="n" id="ss-circle-name">Outkasts</span><svg><use href="#ss-i-down"/></svg></button>
    <div id="ss-top-end">
      <button id="ss-home" type="button" aria-label="Back to Home"><svg><use href="#ss-i-home"/></svg><span>Home</span></button>
      <div id="ss-live" role="status"><i></i><span>Live</span></div>
    </div>
  </div>
  <div id="ss-pop" class="on" role="dialog">
    <div class="bd"></div>
    <div class="pan">
      <div class="ph"><h2>Switch circle</h2><button class="ss-round" type="button" aria-label="Close"><svg><use href="#ss-i-x"/></svg></button></div>
      <button type="button" id="ss-pop-home"><svg><use href="#ss-i-home"/></svg><span>Back to Home</span></button>
      <div class="pl" id="ss-pop-l">
        <div class="ss-row cur"><div class="ss-av">O</div><div class="ss-who"><div class="ss-name">Outkasts</div><div class="ss-where">You are here</div></div><span class="ss-ok">Here</span></div>
        <div class="ss-row"><div class="ss-av">F</div><div class="ss-who"><div class="ss-name">Family</div><div class="ss-where">2 live now</div></div><svg class="ss-go"><use href="#ss-i-down" transform="rotate(-90 12 12)"/></svg></div>
        <div class="ss-row"><div class="ss-av">J</div><div class="ss-who"><div class="ss-name">Jace Crew</div><div class="ss-where">Crew</div></div><svg class="ss-go"><use href="#ss-i-down" transform="rotate(-90 12 12)"/></svg></div>
        <div class="ss-row"><div class="ss-av">O</div><div class="ss-who"><div class="ss-name">Our Crew</div><div class="ss-where">1 resting</div></div><svg class="ss-go"><use href="#ss-i-down" transform="rotate(-90 12 12)"/></svg></div>
        <div class="ss-row"><div class="ss-av">T</div><div class="ss-who"><div class="ss-name">Trail Crew</div><div class="ss-where">Crew</div></div><svg class="ss-go"><use href="#ss-i-down" transform="rotate(-90 12 12)"/></svg></div>
      </div>
    </div>
  </div>
</div>
<script>
  function box(el) {
    var r = el.getBoundingClientRect();
    return { t: Math.round(r.top), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height), l: Math.round(r.left), r: Math.round(r.right) };
  }
  var names = [].map.call(document.querySelectorAll('#ss-pop .ss-name'), function (el) {
    var row = el.closest('.ss-row');
    var go = row.querySelector('.ss-go');
    var cs = getComputedStyle(el);
    return {
      name: el.textContent,
      box: box(el),
      row: box(row),
      go: go ? box(go) : null,
      color: cs.color,
      visible: el.getBoundingClientRect().width >= 48 && cs.visibility !== 'hidden' && cs.opacity !== '0'
    };
  });
  var homeMap = document.getElementById('ss-home');
  var homePop = document.getElementById('ss-pop-home');
  var report = {
    viewW: window.innerWidth,
    viewH: window.innerHeight,
    names: names,
    homeMap: box(homeMap),
    homeMapText: homeMap.textContent.trim(),
    homePop: box(homePop),
    homePopText: homePop.textContent.trim(),
    homePopVisible: !homePop.hidden && getComputedStyle(homePop).display !== 'none' && homePop.getBoundingClientRect().height >= 44
  };
  document.body.setAttribute('data-report', JSON.stringify(report));
</script>
</body>
</html>`;
}

const chrome = ['google-chrome', 'chromium', 'chromium-browser'].find((bin) => {
  const r = spawnSync(bin, ['--version'], { encoding: 'utf8' });
  return r.status === 0;
});
check('headless Chrome is available for the mobile layout check', !!chrome);

if (chrome) {
  const dir = join(tmpdir(), 'gl-switch-circle-1125');
  mkdirSync(dir, { recursive: true });
  const profile = join(dir, 'chrome-profile');
  mkdirSync(profile, { recursive: true });
  copyFileSync('public/css/app.css', join(dir, 'app.css'));
  const file = join(dir, 'switch-390.html');
  writeFileSync(file, layoutPage());
  const chromeArgs = (extra) => [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
    '--no-first-run', '--disable-extensions', `--user-data-dir=${profile}`,
    '--virtual-time-budget=2500', '--timeout=5000',
    ...extra,
  ];
  const dump = spawnSync(chrome, chromeArgs([
    '--window-size=390,844', '--dump-dom', `file://${file}`,
  ]), { encoding: 'utf8', timeout: 20000 });
  const html = dump.stdout || '';
  const m = /data-report="([^"]*)"/.exec(html);
  let report = null;
  try { report = m ? JSON.parse(m[1].replace(/&quot;/g, '"')) : null; } catch (e) { report = null; }
  check('measured the Switch circle drawer at 390px', !!report, dump.stderr ? dump.stderr.slice(-240) : 'no report');
  if (report) {
    check('layout measured a usable viewport', report.viewW >= 360 && report.viewH >= 600, `${report.viewW}x${report.viewH}`);
    const expected = ['Outkasts', 'Family', 'Jace Crew', 'Our Crew', 'Trail Crew'];
    expected.forEach((name, i) => {
      const row = report.names[i];
      const ok = row && row.name === name && row.visible && row.box.w >= 48 && row.row.h <= 80
        && (!row.go || (row.go.w <= 24 && row.go.h <= 24));
      check(`circle row is compact and readable: ${name}`, ok, JSON.stringify(row));
    });
    check('map Home button is on screen',
      report.homeMapText === 'Home' && report.homeMap.w >= 48 && report.homeMap.h >= 28
      && report.homeMap.t >= 0 && report.homeMap.r <= report.viewW + 1,
      JSON.stringify(report.homeMap));
    check('Switch circle Back to Home is visible without scrolling',
      report.homePopVisible && /Back to Home/.test(report.homePopText)
      && report.homePop.t >= 0 && report.homePop.b <= report.viewH
      && report.homePop.l >= 0 && report.homePop.r <= report.viewW + 1,
      JSON.stringify(report.homePop));
  }
  const shot = '/tmp/switch-circle-home-390.png';
  spawnSync(chrome, chromeArgs([
    '--window-size=390,844', `--screenshot=${shot}`, `file://${file}`,
  ]), { encoding: 'utf8', timeout: 20000 });
  check('wrote the Switch circle mobile screenshot', existsSync(shot), shot);

  const mapFile = join(dir, 'map-home-390.html');
  writeFileSync(mapFile, layoutPage().replace('id="ss-pop" class="on"', 'id="ss-pop"'));
  const mapShot = '/tmp/map-home-390.png';
  spawnSync(chrome, chromeArgs([
    '--window-size=390,844', `--screenshot=${mapShot}`, `file://${mapFile}`,
  ]), { encoding: 'utf8', timeout: 20000 });
  check('wrote the map Home mobile screenshot', existsSync(mapShot), mapShot);
}

console.log(fail ? `\n${fail} failing` : '\nall pass');
process.exit(fail ? 1 : 0);
