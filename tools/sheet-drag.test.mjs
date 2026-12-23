// Build 1119: crew sheet uses a grab handle, not Peek / Half / Full buttons.
// Drag follows the pointer and snaps on release. Map padding stays frozen while
// the sheet is moving so the WebGL canvas is not restaged every frame.
import { readFileSync } from 'node:fs';

const src = readFileSync('public/index.html', 'utf8').replace(/\r\n/g, '\n');
const css = readFileSync('public/css/app.css', 'utf8').replace(/\r\n/g, '\n');
let fail = 0;
const check = (name, ok, detail) => {
  if (!ok) fail++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
};

check('Peek / Half / Full segmented buttons are gone',
  !/id="ss-stops"/.test(src) && !/>Peek<\/button>/.test(src) && !/>Half<\/button>/.test(src) && !/>Full<\/button>/.test(src));
check('grab handle is present and labelled',
  /id="ss-grab"[^>]*aria-label="Drag or tap to resize the crew sheet"/.test(src));
check('grab handle is a generous 48px drag zone',
  /#ss-grab \{[\s\S]*?min-height: 48px;[\s\S]*?touch-action: none;/.test(css));
check('grab pill is wide, tall, and high-contrast',
  /#ss-grab i \{[\s\S]*?width: 52px; height: 6px;[\s\S]*?background: #d7e2e6;/.test(css));
check('header drag zone uses grab cursor and no touch scrolling',
  /#ss-head, #ss-peek, #ss-grab \{ touch-action: none; cursor: grab; \}/.test(src));
check('sheet list keeps native vertical scrolling',
  /#ss-list \{[\s\S]*?touch-action: pan-y;/.test(css));
check('drag marks the sheet so padding is not rewritten mid-gesture',
  /window\._ssSheetDragging = true;/.test(src)
  && /if \(window\._ssSheetDragging\) return;/.test(src));
check('padding is applied after snap, not during pointermove',
  /function move\(e\) \{[\s\S]*?window\._ssSheetDragging = true;[\s\S]*?sh\.style\.transform/.test(src)
  && !/function move\(e\) \{[\s\S]*?_applyMapPadding/.test(src)
  && /function settlePadding\(\) \{[\s\S]*?_applyMapPadding/.test(src));
check('_followPadding freezes the last settled sheet bottom while dragging',
  /if \(window\._ssSheetDragging && window\._ssSettledSheetBottom != null\)/.test(src));
check('group-follow does not setPadding while the sheet is being dragged',
  /if \(_off && !window\._ssSheetDragging\) map\.setPadding\(_pad\);/.test(src));

{
  const tap = src.match(/window\._ssTapStop = function \(st\) \{[\s\S]*?\n  \};/);
  const snap = src.match(/window\._ssSnapStop = function \(y, vy, halfY, peekY\) \{[\s\S]*?\n  \};/);
  check('tap and snap helpers are shipped', !!(tap && snap));
  if (tap && snap) {
    const win = {};
    const fns = new Function('window', tap[0] + '\n' + snap[0] + '\nreturn { tap: window._ssTapStop, snap: window._ssSnapStop };')(win);
    check('tap from Peek opens Half', fns.tap('peek') === 'half');
    check('tap from Half returns to Peek', fns.tap('half') === 'peek');
    check('tap from Full returns to Peek', fns.tap('full') === 'peek');
    check('slow drag near Half snaps to Half', fns.snap(320, 0, 320, 640) === 'half');
    check('slow drag near Peek snaps to Peek', fns.snap(630, 0, 320, 640) === 'peek');
    check('slow drag near Full snaps to Full', fns.snap(12, 0, 320, 640) === 'full');
    check('fast upward flick advances toward Full', fns.snap(300, -0.8, 320, 640) === 'full');
    check('fast downward flick advances toward Peek', fns.snap(340, 0.8, 320, 640) === 'peek');
  }
}

console.log(fail ? `\n${fail} failing` : '\nall pass');
process.exit(fail ? 1 : 0);
