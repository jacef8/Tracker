// Android 1.5.20: truck-map pins and name pills stay above the Me | Crew | Picks dock.
import { readFileSync } from 'node:fs';

const gradle = readFileSync('native-app/android/app/build.gradle', 'utf8');
const layout = readFileSync('native-app/android/app/src/main/java/com/groundlink/app/CarPinLayout.java', 'utf8');
const renderer = readFileSync('native-app/android/app/src/main/java/com/groundlink/app/CarMapRenderer.java', 'utf8');
const screen = readFileSync('native-app/android/app/src/main/java/com/groundlink/app/CarMapScreen.java', 'utf8');
const latest = JSON.parse(readFileSync('public/native-latest.json', 'utf8'));
let fail = 0;
const check = (name, ok, detail) => {
  if (!ok) fail++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
};

check('Android version is 1.5.20 / 49',
  /versionCode 49/.test(gradle) && /versionName "1.5.20"/.test(gradle));

check('native-latest offers Android 1.5.20 / 49 for phone and car',
  latest.android === 49 && latest.androidVersion === '1.5.20'
  && latest.androidCar === 49 && latest.androidCarVersion === '1.5.20'
  && latest.ios === 85 && latest.iosVersion === '1.0.25');

check('camera pads include the dock, the name pill, and breathing room',
  /pinBelow/.test(layout) && /breath/.test(layout)
  && /dockBottomMargin/.test(layout)
  && /padBot = dockBottomMargin\(density\) \+ Math\.max\(0, dockHeight\) \+ pinBelow\(density\) \+ air/.test(layout)
  && /padRight = padLeft \+ Math\.max\(0, railRoom\)/.test(layout));

check('Crew / Picks fit uses the four-sided safe pads',
  /cameraPadValues\(\)/.test(renderer)
  && /freeRectF\(padX, padTop, padBot, pads\[3\]\)/.test(renderer)
  && /map\.fit\(pts, autoZoom \? Double\.NaN : manualZ\)/.test(screen));

check('Me follow and single-person focus use the same dock clearance',
  /freeBottom\(\) \{ return dockTop\(\) - CarPinLayout\.pinBelow\(k\) - CarPinLayout\.breath\(k\); \}/.test(renderer)
  && /map\.aimAt\(me\.lat, me\.lng, z, map\.freeX\(\)/.test(screen)
  && /map\.aimAt\(f\.lat, f\.lng, z, map\.freeX\(\)/.test(screen));

check('pins and labels clip to the map above the dock and draw under the toolbar',
  /clipMapArea\(c\)/.test(renderer)
  && /if \(i >= 1 && i <= 4\) clipMapArea\(c\)/.test(renderer)
  && /layer\(c, 0\); layer\(c, 1\); layer\(c, 2\); layer\(c, 3\); layer\(c, 4\); layer\(c, 6\);/.test(renderer)
  && /mapClipBottom\(\) - 4 \* k/.test(renderer));

if (fail) {
  console.error(fail + ' failed');
  process.exit(1);
}
